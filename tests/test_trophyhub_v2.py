"""
Suíte de testes automatizados para o TrophyHub v2:
- Extração de cor dominante (HSV)
- Migração e CRUD do banco SQLite (status de backlog, instalacao, notas, flags)
- Detecção segura local do cliente Steam no Windows
- Endpoints da API FastAPI (/api/bootstrap, /api/games, /api/achievements)
"""

import os
from pathlib import Path
import tempfile
import unittest

os.environ["TROPHYHUB_SKIP_STARTUP_ENRICH"] = "1"

from fastapi.testclient import TestClient
from PIL import Image

from backend.server import create_app
from connectors.steam_local import detect_installed_steam_games, detect_local_steam_accounts
from core.cover_manager import extract_dominant_color
from core.database import Database
from core.models import AchievementDTO, GameDTO


class TrophyHubV2Tests(unittest.TestCase):
    def test_extract_dominant_color_picks_vibrant_hue(self) -> None:
        img = Image.new("RGB", (64, 64), (12, 12, 16))
        for x in range(16, 48):
            for y in range(16, 48):
                img.putpixel((x, y), (220, 48, 60))
        hex_color = extract_dominant_color(img)
        self.assertTrue(hex_color.startswith("#") and len(hex_color) == 7)
        r = int(hex_color[1:3], 16)
        b = int(hex_color[5:7], 16)
        self.assertGreater(r, b)

    def test_database_v2_fields_and_batch_upsert(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = Database(db_path=Path(tmp) / "test.db")
            ext_map = db.upsert_games_batch(
                [
                    GameDTO(
                        external_id="1091500",
                        source="steam",
                        platform_label="Steam",
                        title="Cyberpunk 2077",
                        playtime_minutes=4800,
                        dominant_color="#facc15",
                        play_status="playing",
                        is_installed=True,
                        achievements=[
                            AchievementDTO(
                                external_id="ach_1",
                                name="O Louco",
                                unlocked=True,
                            ),
                            AchievementDTO(
                                external_id="ach_2",
                                name="O Diabo",
                                unlocked=False,
                                is_missable=True,
                                is_focused=True,
                            ),
                        ],
                    )
                ]
            )
            gid = ext_map["1091500"]
            game = db.get_game(gid)
            self.assertIsNotNone(game)
            assert game is not None
            self.assertEqual(game.dominant_color, "#facc15")
            self.assertEqual(game.play_status, "playing")
            self.assertTrue(game.is_installed)
            self.assertEqual(game.total_achievements, 2)
            self.assertEqual(game.unlocked_achievements, 1)

            db.update_game_status(gid, "platinum")
            updated = db.get_game(gid)
            assert updated is not None
            self.assertTrue(updated.is_platinum)

    def test_steam_local_detection_runs_safely(self) -> None:
        accounts = detect_local_steam_accounts()
        installed = detect_installed_steam_games()
        self.assertIsInstance(accounts, list)
        self.assertIsInstance(installed, dict)

    def test_fastapi_endpoints_flow(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            test_app = create_app(
                db_path=Path(tmp) / "api_test.db",
                run_startup_enrichment=False,
            )
            client = TestClient(test_app)

            boot = client.get("/api/bootstrap")
            self.assertEqual(boot.status_code, 200)
            self.assertEqual(len(boot.json()["games"]), 0)

            # Carrega jogos demo explicitamente via endpoint
            seed_res = client.post("/api/mock/seed")
            self.assertEqual(seed_res.status_code, 200)

            boot = client.get("/api/bootstrap")
            payload = boot.json()
            self.assertGreaterEqual(len(payload["games"]), 8)

            first_game_id = payload["games"][0]["id"]

            # Atualiza status do jogo para 'playing', favorita e salva nota
            patch_res = client.patch(
                f"/api/games/{first_game_id}",
                json={
                    "play_status": "playing",
                    "is_favorite": True,
                    "personal_notes": "Testando nota v2",
                },
            )
            self.assertEqual(patch_res.status_code, 200)
            self.assertEqual(patch_res.json()["game"]["play_status"], "playing")
            self.assertTrue(patch_res.json()["game"]["is_favorite"])
            self.assertEqual(
                patch_res.json()["game"]["personal_notes"], "Testando nota v2"
            )

            # Atualiza perfil customizado
            prof_res = client.patch(
                "/api/profile",
                json={
                    "nickname": "RenanHunter",
                    "title_badge": "Mestre das Platinas",
                    "bio": "Buscando 100% nos melhores jogos.",
                },
            )
            self.assertEqual(prof_res.status_code, 200)
            self.assertEqual(prof_res.json()["profile"]["nickname"], "RenanHunter")

            # Testa Lista de Desejos (adicionar, listar e remover)
            wl_add = client.post(
                "/api/wishlist/1174180",
                json={
                    "title": "Red Dead Redemption 2",
                    "final_price": "R$ 74,97",
                    "original_price": "R$ 299,90",
                    "discount_pct": 75,
                    "is_historical_low": True,
                },
            )
            self.assertEqual(wl_add.status_code, 200)
            wl_list = client.get("/api/wishlist")
            self.assertEqual(wl_list.status_code, 200)
            self.assertEqual(wl_list.json()["count"], 1)

            wl_del = client.delete("/api/wishlist/1174180")
            self.assertEqual(wl_del.status_code, 200)
            self.assertEqual(client.get("/api/wishlist").json()["count"], 0)

            # Cria jogo manual via multipart form
            create_res = client.post(
                "/api/games/manual",
                data={
                    "title": "Bloodborne",
                    "platform_label": "PS4",
                    "playtime_hours": "62.5",
                    "play_status": "platinum",
                    "raw_achievements_lines": "[x] Bloodborne | Todos os troféus obtidos",
                },
            )
            self.assertEqual(create_res.status_code, 200)
            created_game = create_res.json()["game"]
            self.assertEqual(created_game["title"], "Bloodborne")
            self.assertTrue(created_game["is_platinum"])

            # Testa Hardware Detector
            hw_res = client.get("/api/system/hardware")
            self.assertEqual(hw_res.status_code, 200)
            hw = hw_res.json()["hardware"]
            self.assertIn(hw["recommended_tier"], ("low", "mid", "high"))
            self.assertGreater(hw["ram_gb"], 0)

            # Testa ciclo de sessão de telemetria e persistência no SQLite
            start_res = client.post(
                "/api/telemetry/session/start",
                json={"game_id": created_game["id"], "preset_applied": ""},
            )
            self.assertEqual(start_res.status_code, 200)
            self.assertTrue(start_res.json()["recording"])

            stop_res = client.post("/api/telemetry/session/stop")
            self.assertEqual(stop_res.status_code, 200)
            self.assertTrue(stop_res.json()["saved"])

            tel_res = client.get(f"/api/games/{created_game['id']}/telemetry")
            self.assertEqual(tel_res.status_code, 200)
            self.assertGreaterEqual(len(tel_res.json()["sessions"]), 1)

            # Testa toggle de Auto-Sync
            auto_off = client.post("/api/sync/auto-toggle", json={"enabled": False})
            self.assertEqual(auto_off.status_code, 200)
            self.assertFalse(auto_off.json()["auto_sync_enabled"])
            auto_on = client.post("/api/sync/auto-toggle", json={"enabled": True})
            self.assertTrue(auto_on.json()["auto_sync_enabled"])

    def test_fps_metrics_calculation(self):
        from core.telemetry_service import compute_fps_metrics, is_ignored_helper_exe

        # 99 frames a 10ms (100 FPS) e 1 frame lento a 20ms (50 FPS)
        frametimes = [10.0] * 99 + [20.0]
        avg_fps, low_1_pct, avg_ms = compute_fps_metrics(frametimes)
        self.assertIsNotNone(avg_fps)
        self.assertIsNotNone(low_1_pct)
        self.assertAlmostEqual(avg_fps, 99.0, delta=0.5)
        self.assertAlmostEqual(low_1_pct, 50.0, delta=0.5)
        self.assertAlmostEqual(avg_ms, 10.1, delta=0.1)

        # Valida filtro de executáveis auxiliares vs executável principal
        self.assertTrue(is_ignored_helper_exe("UnityCrashHandler64.exe"))
        self.assertTrue(is_ignored_helper_exe("EasyAntiCheat_EOS.exe"))
        self.assertFalse(is_ignored_helper_exe("SoTGame.exe"))
        self.assertFalse(is_ignored_helper_exe("eldenring.exe"))

    def test_psn_connector_validation_and_helpers(self):
        from connectors.psn_connector import PSNConnector, _pick_primary_platform

        conn = PSNConnector()
        self.assertTrue(conn.is_available)
        self.assertFalse(conn.is_configured())
        ok, msg = conn.validate_credentials()
        self.assertFalse(ok)
        self.assertTrue(len(msg) > 0)

        # NPSSO curto deve ser rejeitado sem chamar rede
        conn.configure(npsso="curto123", auth_mode="npsso")
        ok2, msg2 = conn.validate_credentials()
        self.assertFalse(ok2)
        self.assertIn("64", msg2)

        lbl, enum_name = _pick_primary_platform(["PS4", "PS5"])
        self.assertEqual(lbl, "PS5")
        self.assertEqual(enum_name, "PS5")

    def test_local_api_token_middleware_blocks_unauthorized(self):
        import os
        from fastapi.testclient import TestClient
        from backend.server import create_app

        prev = os.environ.get("TROPHYHUB_LOCAL_TOKEN")
        try:
            os.environ["TROPHYHUB_LOCAL_TOKEN"] = "secret_session_token_123"
            with tempfile.TemporaryDirectory() as tmpdir:
                app = create_app(
                    db_path=Path(tmpdir) / "sec.db",
                    run_startup_enrichment=False,
                )
                client = TestClient(app)
                # /api/health continua acessível sem token
                self.assertEqual(client.get("/api/health").status_code, 200)
                # /api/bootstrap sem token é bloqueado (403)
                self.assertEqual(client.get("/api/bootstrap").status_code, 403)
                # /api/bootstrap com token correto funciona (200)
                ok = client.get(
                    "/api/bootstrap",
                    headers={"X-TrophyHub-Token": "secret_session_token_123"},
                )
                self.assertEqual(ok.status_code, 200)
        finally:
            if prev is None:
                os.environ.pop("TROPHYHUB_LOCAL_TOKEN", None)
            else:
                os.environ["TROPHYHUB_LOCAL_TOKEN"] = prev


if __name__ == "__main__":
    unittest.main()

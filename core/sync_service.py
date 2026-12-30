"""
Serviço de sincronização paralela e enriquecimento visual em background (v2).
Elimina travamentos de UI sincronizando em duas etapas com ThreadPoolExecutor:
1. Biblioteca + status instalado + URLs de capas em lote (< 2-3s)
2. Download/cópia paralela de capas + extração de cor dominante + conquistas em background
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
import threading
import time
from typing import Any, Callable, Optional

from connectors import (
    BaseConnector,
    ConnectorError,
    ManualConnector,
    PSNConnector,
    ProgressCallback,
    RetroAchievementsConnector,
    SteamConnector,
    XboxConnector,
    detect_installed_steam_games,
)
from core.cover_manager import CoverManager
from core.database import Database
from core.models import GameRecord


@dataclass
class SyncSummary:
    source_name: str
    synced_games: int
    synced_achievements: int
    cached_covers: int
    timestamp: str


class SyncService:
    """Orquestra conectores, cache paralelo de capas, cores dominantes e conquistas."""

    def __init__(self, db: Database, cover_manager: CoverManager) -> None:
        self.db = db
        self.cover_manager = cover_manager
        self._lock = threading.Lock()

        # Tokens de sessão ficam em memória (enviados pelo Electron DPAPI safeStorage)
        self._session_access_token: str = ""
        self._psn_npsso: str = self.db.get_setting("psn_npsso", "")

        self.steam = SteamConnector(
            api_key=self.db.get_setting("steam_api_key", ""),
            steam_id64=self.db.get_setting("steam_id64", ""),
            access_token="",
        )
        self.psn = PSNConnector(
            npsso=self._psn_npsso,
            online_id=self.db.get_setting("psn_online_id", ""),
            auth_mode=self.db.get_setting("psn_auth_mode", ""),
        )
        self.manual = ManualConnector(db=self.db, cover_manager=self.cover_manager)

        self._connectors: dict[str, BaseConnector] = {
            self.steam.source_id: self.steam,
            self.psn.source_id: self.psn,
            self.manual.source_id: self.manual,
            "retroachievements": RetroAchievementsConnector(),
            "xbox": XboxConnector(),
        }

        self._state: dict[str, Any] = {
            "is_running": False,
            "active_source": "",
            "phase": "idle",
            "message": "",
            "progress": 0.0,
            "synced_games": 0,
            "synced_achievements": 0,
            "error": "",
            "data_version": 1,
            "auto_sync_enabled": self.db.get_setting("auto_sync_enabled", "1") != "0",
            "last_auto_check": "",
            "recent_unlocks": [],
        }
        self._unlock_seq: int = 0
        self._auto_watcher_started: bool = False

    def bump_version(self) -> None:
        with self._lock:
            self._state["data_version"] += 1

    def get_sync_state(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._state)

    def _update_state(self, **kwargs: Any) -> None:
        with self._lock:
            self._state.update(kwargs)
            if kwargs.get("bump"):
                self._state["data_version"] += 1
                self._state.pop("bump", None)

    def set_steam_session(
        self, steam_id64: str, access_token: str, persona_name: str = ""
    ) -> None:
        """Registra a sessão autenticada da Steam (vinda do Electron safeStorage)."""
        self._session_access_token = access_token.strip()
        self.db.set_setting("steam_id64", steam_id64.strip())
        self.db.set_setting("steam_auth_mode", "session")
        if persona_name.strip():
            self.db.set_setting("steam_persona", persona_name.strip())
        self.reload_credentials()

    def disconnect_steam(self) -> None:
        self._session_access_token = ""
        self.db.set_setting("steam_auth_mode", "")
        self.db.set_setting("steam_persona", "")
        self.db.set_setting("steam_api_key", "")
        self.db.set_setting("steam_id64", "")
        self.reload_credentials()
        self.bump_version()

    def set_psn_session(
        self,
        npsso: str = "",
        online_id: str = "",
        auth_mode: str = "npsso",
        persist_npsso_in_db: bool = True,
    ) -> None:
        """Registra credenciais/sessão da PlayStation Network (NPSSO, Popup Sony ou ID Público)."""
        clean_npsso = npsso.strip()
        clean_id = online_id.strip()
        if clean_npsso:
            self._psn_npsso = clean_npsso
            if persist_npsso_in_db:
                self.db.set_setting("psn_npsso", clean_npsso)
        elif auth_mode == "public_id":
            # Mantém npsso existente em memória apenas se o usuário já tinha um; senão fica vazio
            pass
        if clean_id:
            self.db.set_setting("psn_online_id", clean_id)
        self.db.set_setting("psn_auth_mode", auth_mode.strip() or "npsso")
        self.reload_credentials()

    def disconnect_psn(self) -> None:
        self._psn_npsso = ""
        self.db.set_setting("psn_npsso", "")
        self.db.set_setting("psn_online_id", "")
        self.db.set_setting("psn_auth_mode", "")
        self.reload_credentials()
        self.bump_version()

    def reload_credentials(self) -> None:
        self.steam.configure(
            api_key=self.db.get_setting("steam_api_key", ""),
            steam_id64=self.db.get_setting("steam_id64", ""),
            access_token=self._session_access_token,
        )
        self.psn.configure(
            npsso=self._psn_npsso or self.db.get_setting("psn_npsso", ""),
            online_id=self.db.get_setting("psn_online_id", ""),
            auth_mode=self.db.get_setting("psn_auth_mode", ""),
        )

    def list_connectors_info(self) -> list[dict[str, Any]]:
        self.reload_credentials()
        result: list[dict[str, Any]] = []
        for c in self._connectors.values():
            result.append(
                {
                    "source_id": c.source_id,
                    "display_name": c.display_name,
                    "is_available": c.is_available,
                    "requires_credentials": c.requires_credentials,
                    "is_configured": c.is_configured(),
                }
            )
        return result

    def enrich_existing_library_async(self) -> None:
        """
        Roda uma vez na inicialização em background para:
        1. Marcar quais jogos existentes estão instalados na Steam do PC neste momento
        2. Extrair cores dominantes que ainda estejam vazias nos 204+ jogos já salvos
        3. Baixar/copiar capas faltantes de jogos 2024–2026+ (ex: Forza Horizon 6, RuneScape)
        """

        def worker() -> None:
            try:
                installed_map = detect_installed_steam_games()
                if installed_map:
                    self.db.update_installed_flags("steam", set(installed_map.keys()))
                    self.bump_version()

                games = self.db.list_games()
                missing_visuals: list[GameRecord] = []
                for g in games:
                    has_file = bool(
                        g.cover_local_path and Path(g.cover_local_path).exists()
                    )
                    if not has_file or not g.dominant_color:
                        missing_visuals.append(g)

                if not missing_visuals:
                    return

                # Busca em lote URLs novas da loja para jogos Steam sem arquivo local
                steam_missing_cover_ids = [
                    g.external_id
                    for g in missing_visuals
                    if g.source == "steam"
                    and not (g.cover_local_path and Path(g.cover_local_path).exists())
                ]
                batch_urls: dict[str, str] = {}
                if steam_missing_cover_ids:
                    batch_urls = self.steam.fetch_store_capsules_batch(
                        steam_missing_cover_ids
                    )

                def process_one(g: GameRecord) -> bool:
                    has_file = bool(
                        g.cover_local_path and Path(g.cover_local_path).exists()
                    )
                    if has_file and not g.dominant_color:
                        color = self.cover_manager.extract_color_from_path(
                            g.cover_local_path, g.platform_label
                        )
                        self.db.update_game_visuals(g.id, dominant_color=color)
                        return True

                    if g.source == "steam":
                        pref_url = batch_urls.get(g.external_id, g.cover_url)
                        local_p, color = self.cover_manager.ensure_steam_cover(
                            g.external_id, preferred_url=pref_url, title=g.title
                        )
                        if local_p:
                            self.db.update_game_visuals(
                                g.id,
                                cover_local_path=local_p,
                                dominant_color=color,
                                cover_url=pref_url,
                            )
                            return True
                    elif g.source == "psn":
                        local_p, color = self.cover_manager.ensure_remote_cover(
                            f"psn_{g.external_id}",
                            g.cover_url,
                            g.title,
                            g.platform_label,
                        )
                        if local_p:
                            self.db.update_game_visuals(
                                g.id, cover_local_path=local_p, dominant_color=color
                            )
                            return True
                    else:
                        local_p, color = self.cover_manager.ensure_procedural_cover(
                            g.external_id, g.title, g.platform_label
                        )
                        self.db.update_game_visuals(
                            g.id, cover_local_path=local_p, dominant_color=color
                        )
                        return True
                    return False

                updated_count = 0
                with ThreadPoolExecutor(max_workers=10) as pool:
                    futures = [pool.submit(process_one, g) for g in missing_visuals]
                    for fut in as_completed(futures):
                        try:
                            if fut.result():
                                updated_count += 1
                                if updated_count % 20 == 0:
                                    self.bump_version()
                        except Exception:
                            continue

                if updated_count > 0:
                    self.bump_version()
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()

    def start_sync_async(self, source_id: str = "all") -> bool:
        """Inicia sincronização completa em thread de background caso não esteja rodando."""
        self.reload_credentials()
        sources_to_run: list[str] = []
        if source_id == "all":
            if self.steam.is_configured():
                sources_to_run.append("steam")
            if self.psn.is_configured():
                sources_to_run.append("psn")
            if not sources_to_run:
                sources_to_run = ["steam"]
        else:
            sources_to_run = [source_id]

        initial_label = (
            "Conectando à PlayStation Network..."
            if sources_to_run == ["psn"]
            else "Conectando às plataformas..."
        )

        with self._lock:
            if self._state["is_running"]:
                return False
            self._state.update(
                {
                    "is_running": True,
                    "active_source": sources_to_run[0],
                    "phase": "library",
                    "message": initial_label,
                    "progress": 0.04,
                    "synced_games": 0,
                    "synced_achievements": 0,
                    "error": "",
                }
            )

        def runner() -> None:
            try:
                total_g = 0
                total_a = 0
                for idx, sid in enumerate(sources_to_run):
                    is_last = idx == len(sources_to_run) - 1
                    summary = self.sync_connector(
                        source_id=sid,
                        remove_mock_on_success=True,
                        finalize_state=is_last,
                        on_progress=lambda msg, pct: self._update_state(
                            message=msg, progress=pct
                        ),
                    )
                    total_g += summary.synced_games
                    total_a += summary.synced_achievements
                if len(sources_to_run) > 1:
                    self._update_state(
                        is_running=False,
                        active_source="",
                        phase="done",
                        message=f"Sincronização concluída! {total_g} jogos e {total_a} conquistas/troféus.",
                        progress=1.0,
                        synced_games=total_g,
                        synced_achievements=total_a,
                        bump=True,
                    )
            except ConnectorError as exc:
                self._update_state(
                    is_running=False,
                    active_source="",
                    phase="error",
                    error=str(exc),
                    message=str(exc),
                    progress=0.0,
                )
            except Exception as exc:
                self._update_state(
                    is_running=False,
                    active_source="",
                    phase="error",
                    error=f"Falha inesperada: {exc}",
                    message=f"Falha inesperada: {exc}",
                    progress=0.0,
                )

        threading.Thread(target=runner, daemon=True).start()
        return True

    def sync_connector(
        self,
        source_id: str = "steam",
        remove_mock_on_success: bool = True,
        on_progress: Optional[ProgressCallback] = None,
        finalize_state: bool = True,
    ) -> SyncSummary:
        """
        Executa sincronização paralela de alta velocidade:
        1. Salva a biblioteca em lote imediatamente (< 2-3s)
        2. Baixa/otimiza capas + extrai cores em paralelo (10 workers)
        3. Sincroniza conquistas dos jogos jogados em paralelo (8 workers)
        """
        self.reload_credentials()
        self._update_state(active_source=source_id)
        connector = self._connectors[source_id]

        if self.db.count_games(include_mock=False) > 0:
            self.db.create_backup(tag="pre_sync")

        games_dtos = connector.fetch_library(on_progress=on_progress)

        if remove_mock_on_success and games_dtos and self.db.has_mock_games():
            self.db.clear_mock_games()

        # Fase 1: Grava todos os jogos em uma única transação SQLite (~40ms)
        ext_to_id = self.db.upsert_games_batch(games_dtos)
        total_games = len(games_dtos)
        self._update_state(
            phase="covers",
            synced_games=total_games,
            message=f"{total_games} jogos carregados! Otimizando capas e cores...",
            progress=0.32,
            bump=True,
        )

        # Fase 2: Capas + Cores Dominantes em paralelo (10 threads)
        covers_cached = 0

        def cache_cover_task(dto_item: Any) -> bool:
            gid = ext_to_id.get(dto_item.external_id)
            if not gid:
                return False
            if dto_item.source == "steam":
                local_p, color = self.cover_manager.ensure_steam_cover(
                    dto_item.external_id,
                    preferred_url=dto_item.cover_url,
                    title=dto_item.title,
                )
            elif dto_item.source == "psn":
                local_p, color = self.cover_manager.ensure_remote_cover(
                    f"psn_{dto_item.external_id}",
                    dto_item.cover_url,
                    dto_item.title,
                    dto_item.platform_label,
                )
            else:
                return False
            if local_p:
                self.db.update_game_visuals(
                    gid, cover_local_path=local_p, dominant_color=color
                )
                return True
            return False

        done_covers = 0
        with ThreadPoolExecutor(max_workers=10) as cover_pool:
            futs = [cover_pool.submit(cache_cover_task, dto) for dto in games_dtos]
            for fut in as_completed(futs):
                done_covers += 1
                try:
                    if fut.result():
                        covers_cached += 1
                except Exception:
                    pass
                if done_covers % 15 == 0 or done_covers == total_games:
                    pct = 0.32 + 0.28 * (done_covers / max(1, total_games))
                    self._update_state(
                        message=f"Capas e cores processadas ({done_covers}/{total_games})...",
                        progress=pct,
                        bump=True,
                    )

        # Fase 3: Conquistas / Troféus em paralelo
        self._update_state(
            phase="achievements",
            message=(
                "Sincronizando troféus da PlayStation Network..."
                if source_id == "psn"
                else "Sincronizando conquistas dos jogos jogados..."
            ),
            progress=0.62,
        )
        ach_count = 0

        if source_id == "steam":
            played_dtos = [
                d for d in games_dtos if d.playtime_minutes > 0 or d.is_installed
            ]
            total_played = len(played_dtos)
            if total_played > 0:

                def fetch_ach_task(dto_item: Any) -> int:
                    gid = ext_to_id.get(dto_item.external_id)
                    if not gid:
                        return 0
                    achs = self.steam.fetch_achievements(dto_item.external_id)
                    self.db.upsert_achievements(gid, achs, mark_synced=bool(achs))
                    return len(achs)

                done_ach = 0
                with ThreadPoolExecutor(max_workers=8) as ach_pool:
                    futs = [ach_pool.submit(fetch_ach_task, dto) for dto in played_dtos]
                    for fut in as_completed(futs):
                        done_ach += 1
                        try:
                            ach_count += fut.result()
                        except Exception:
                            pass
                        if done_ach % 10 == 0 or done_ach == total_played:
                            pct = 0.62 + 0.36 * (done_ach / max(1, total_played))
                            self._update_state(
                                synced_achievements=ach_count,
                                message=f"Conquistas sincronizadas ({done_ach}/{total_played} jogos ativos)...",
                                progress=pct,
                                bump=True,
                            )

        elif source_id == "psn" and self.psn.npsso:
            # Sincroniza os troféus dos 40 jogos mais recentes da PSN (respeitando rate limit da Sony);
            # os demais sincronizam sob demanda instantaneamente ao abrir o jogo.
            psn_batch = games_dtos[:40]
            total_psn = len(psn_batch)
            if total_psn > 0:

                def fetch_psn_task(dto_item: Any) -> int:
                    gid = ext_to_id.get(dto_item.external_id)
                    if not gid:
                        return 0
                    achs = self.psn.fetch_achievements(dto_item.external_id)
                    if achs:
                        self.db.upsert_achievements(gid, achs, mark_synced=True)
                    return len(achs)

                done_psn = 0
                with ThreadPoolExecutor(max_workers=3) as psn_pool:
                    futs = [psn_pool.submit(fetch_psn_task, dto) for dto in psn_batch]
                    for fut in as_completed(futs):
                        done_psn += 1
                        try:
                            ach_count += fut.result()
                        except Exception:
                            pass
                        if done_psn % 5 == 0 or done_psn == total_psn:
                            pct = 0.62 + 0.36 * (done_psn / max(1, total_psn))
                            self._update_state(
                                synced_achievements=ach_count,
                                message=f"Troféus PSN sincronizados ({done_psn}/{total_psn} jogos)...",
                                progress=pct,
                                bump=True,
                            )

            # Enriquecimento progressivo em background das artes 4K (GAMEHUB_COVER_ART, LOGO, PORTRAIT_BANNER)
            # apenas para os jogos PSN que ainda não possuem hero_url salvo
            self.enrich_psn_media_async(limit=25)

        stamp = datetime.now().strftime("%d/%m/%Y %H:%M")
        self.db.set_setting(f"last_sync_{source_id}", stamp)
        self.db.set_setting("last_sync", stamp)

        if finalize_state:
            self._update_state(
                is_running=False,
                active_source="",
                phase="done",
                message=f"Sincronização concluída! {total_games} jogos e {ach_count} conquistas/troféus.",
                progress=1.0,
                synced_games=total_games,
                synced_achievements=ach_count,
                bump=True,
            )

        return SyncSummary(
            source_name=connector.display_name,
            synced_games=total_games,
            synced_achievements=ach_count,
            cached_covers=covers_cached,
            timestamp=stamp,
        )

    def set_auto_sync_enabled(self, enabled: bool) -> dict[str, Any]:
        self.db.set_setting("auto_sync_enabled", "1" if enabled else "0")
        self._update_state(auto_sync_enabled=bool(enabled))
        return self.get_sync_state()

    def _record_unlock_event(
        self,
        game: GameRecord,
        newly_unlocked_names: list[str],
        became_platinum: bool,
    ) -> None:
        if not newly_unlocked_names and not became_platinum:
            return
        with self._lock:
            self._unlock_seq += 1
            ev = {
                "id": self._unlock_seq,
                "game_id": game.id,
                "game_title": game.title,
                "platform_label": game.platform_label,
                "new_count": len(newly_unlocked_names),
                "names": newly_unlocked_names[:3],
                "is_platinum": became_platinum,
                "timestamp": datetime.now().strftime("%H:%M"),
            }
            existing = list(self._state.get("recent_unlocks", []))
            existing.append(ev)
            self._state["recent_unlocks"] = existing[-8:]

    def refresh_single_game_with_diff(self, game_id: int) -> int:
        """
        Atualiza conquistas/troféus de um único jogo e detecta se houve novos
        desbloqueios ou nova Platina para disparar notificação discreta na UI.
        """
        self.reload_credentials()
        game = self.db.get_game(game_id)
        if not game:
            return 0

        if game.source == "steam" and self.steam.steam_id64:
            achs = self.steam.fetch_achievements(game.external_id)
        elif game.source == "psn" and self.psn.npsso:
            achs = self.psn.fetch_achievements(game.external_id)
        else:
            return 0

        if not achs:
            return 0

        prev_rows = self.db.list_achievements(game.id)
        was_platinum = game.is_platinum
        prev_unlocked_keys = {
            r.external_id.lower() for r in prev_rows if r.unlocked
        }
        had_baseline = len(prev_rows) > 0

        self.db.upsert_achievements(game.id, achs, mark_synced=True)
        updated_game = self.db.get_game(game.id)

        if had_baseline:
            newly_unlocked = [
                a.name
                for a in achs
                if a.unlocked and a.external_id.lower() not in prev_unlocked_keys
            ]
            became_platinum = bool(
                updated_game and updated_game.is_platinum and not was_platinum
            )
            if newly_unlocked or became_platinum:
                self._record_unlock_event(
                    updated_game or game, newly_unlocked, became_platinum
                )

        self.bump_version()
        return len(achs)

    def run_incremental_sync(self) -> int:
        """
        Checagem leve em segundo plano (1 req Steam + 1 req PSN) que atualiza
        somente jogos recentes cujo progresso/tempo mudou.
        """
        with self._lock:
            if self._state["is_running"]:
                return 0
        self.reload_credentials()
        updated_games = 0

        all_games = self.db.list_games()
        steam_by_ext = {g.external_id: g for g in all_games if g.source == "steam"}
        psn_by_ext = {g.external_id: g for g in all_games if g.source == "psn"}

        # 1. Steam: jogos jogados nas últimas 2 semanas (1 chamada)
        if self.steam.is_configured():
            try:
                recent_steam = self.steam.fetch_recently_played_games()
                for item in recent_steam:
                    appid = str(item.get("appid", "")).strip()
                    if not appid or appid not in steam_by_ext:
                        continue
                    game = steam_by_ext[appid]
                    new_mins = int(item.get("playtime_forever", 0) or 0)
                    # Só consulta conquistas se o tempo jogado aumentou ou se ainda não sincronizou
                    if new_mins > game.playtime_minutes or not game.achievements_synced:
                        if new_mins > game.playtime_minutes:
                            self.db.update_game_playtime(game.id, new_mins)
                        self.refresh_single_game_with_diff(game.id)
                        updated_games += 1
            except Exception:
                pass

        # 2. PlayStation: top 10 títulos mais recentes (1 chamada)
        if self.psn.npsso:
            try:
                recent_psn = self.psn.fetch_recent_trophy_titles(limit=10)
                for item in recent_psn:
                    ext_id = item["external_id"]
                    if ext_id not in psn_by_ext:
                        continue
                    game = psn_by_ext[ext_id]
                    if (
                        item["earned_count"] != game.unlocked_achievements
                        or not game.achievements_synced
                    ):
                        self.refresh_single_game_with_diff(game.id)
                        updated_games += 1
            except Exception:
                pass

        stamp = datetime.now().strftime("%H:%M")
        self._update_state(last_auto_check=stamp)
        if updated_games > 0:
            self.bump_version()
        return updated_games

    def start_auto_sync_watcher(
        self,
        is_game_running_fn: Optional[Callable[[], bool]] = None,
        interval_seconds: int = 600,
    ) -> None:
        """
        Thread daemon leve que executa checagem incremental 8s após abrir o app
        e depois a cada `interval_seconds` (padrão 10 min), pausando durante gameplay.
        """
        if self._auto_watcher_started:
            return
        self._auto_watcher_started = True

        def watcher() -> None:
            time.sleep(8.0)
            while True:
                try:
                    with self._lock:
                        enabled = bool(self._state.get("auto_sync_enabled", True))
                    in_game = bool(is_game_running_fn and is_game_running_fn())
                    if enabled and not in_game:
                        self.run_incremental_sync()
                except Exception:
                    pass
                time.sleep(max(60, interval_seconds))

        threading.Thread(target=watcher, daemon=True).start()

    def enrich_psn_media_for_game(self, game_id: int) -> bool:
        """
        Busca sob demanda (< 1s) os assets 4K oficiais da Sony (GAMEHUB_COVER_ART,
        LOGO e PORTRAIT_BANNER) para um jogo PSN que ainda não tenha hero_url salvo.
        """
        self.reload_credentials()
        game = self.db.get_game(game_id)
        if (
            not game
            or game.source != "psn"
            or game.hero_url
            or not game.platform_title_id
            or not self.psn.npsso
        ):
            return False

        parts = game.external_id.split("|", 1)
        plat_enum = parts[1].strip().upper() if len(parts) > 1 else "PS5"
        hero_url, logo_url, portrait_url = self.psn.fetch_title_media(
            game.platform_title_id, plat_enum
        )
        if not hero_url and not logo_url and not portrait_url:
            return False

        new_cover_path = None
        new_color = None
        if portrait_url and portrait_url != game.cover_url:
            local_p, color = self.cover_manager.ensure_remote_cover(
                f"psn_portrait_{game.external_id}",
                portrait_url,
                game.title,
                game.platform_label,
            )
            new_cover_path = local_p
            new_color = color

        self.db.update_game_visuals(
            game.id,
            cover_local_path=new_cover_path,
            dominant_color=new_color,
            cover_url=portrait_url or None,
            hero_url=hero_url,
            logo_url=logo_url,
        )
        self.bump_version()
        return True

    def enrich_psn_media_async(self, limit: int = 25) -> None:
        """Enriquece em background os N jogos PSN mais recentes que ainda não têm banner 4K."""

        def worker() -> None:
            try:
                self.reload_credentials()
                if not self.psn.npsso:
                    return
                candidates = [
                    g
                    for g in self.db.list_games()
                    if g.source == "psn" and not g.hero_url and g.platform_title_id
                ][:limit]
                for g in candidates:
                    try:
                        self.enrich_psn_media_for_game(g.id)
                    except Exception:
                        continue
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()

    def refresh_single_game_achievements(self, game_id: int) -> int:
        """Sincroniza sob demanda as conquistas/troféus de um jogo específico (< 1s)."""
        return self.refresh_single_game_with_diff(game_id)

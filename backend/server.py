"""
API Local (127.0.0.1) em FastAPI para o TrophyHub v2.
Serve os dados do SQLite em milissegundos, hospeda as capas em cache local (/covers)
e coordena login Steam estilo GOG Galaxy, detecção local e sincronização paralela.
"""

import argparse
import os
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import uvicorn

from connectors import (
    SUPPORTED_MANUAL_PLATFORMS,
    detect_installed_steam_games,
    detect_local_steam_accounts,
    get_steam_install_path,
)
from core.cloud_profile_service import CloudProfileService
from core.cover_manager import CoverManager
from core.database import (
    BACKUPS_DIR,
    COVERS_CACHE_DIR,
    DATA_DIR,
    PROFILE_MEDIA_DIR,
    Database,
)
from core.hardware_detector import get_system_hardware
from core.mock_data import ensure_mock_data_if_empty, seed_mock_data
from core.models import VALID_PLAY_STATUSES
from core.steam_store_service import SteamStoreDiscoveryService
from core.sync_service import SyncService
from core.telemetry_service import TelemetryService


# ----------------------------------------------------------------------
# Schemas Pydantic
# ----------------------------------------------------------------------


class GamePatchPayload(BaseModel):
    play_status: Optional[str] = None
    is_favorite: Optional[bool] = None
    personal_notes: Optional[str] = None
    guide_links: Optional[str] = None
    playtime_hours: Optional[float] = None
    manual_progress_pct: Optional[float] = None
    launch_target: Optional[str] = None


class ProfilePatchPayload(BaseModel):
    nickname: Optional[str] = None
    title_badge: Optional[str] = None
    bio: Optional[str] = None
    accent_color: Optional[str] = None


class AchievementPatchPayload(BaseModel):
    is_missable: Optional[bool] = None
    is_focused: Optional[bool] = None
    unlocked: Optional[bool] = None


class AddAchievementPayload(BaseModel):
    name: str
    description: str = ""
    unlocked: bool = False
    is_missable: bool = False


class SteamSessionPayload(BaseModel):
    steam_id64: str
    access_token: str = ""
    store_access_token: str = ""
    persona_name: str = ""
    auto_sync: bool = True


class WishlistAddPayload(BaseModel):
    title: str = ""
    header_url: str = ""
    poster_url: str = ""
    dominant_color: str = ""
    final_price: str = ""
    original_price: str = ""
    discount_pct: int = 0
    is_historical_low: bool = False


class TelemetryTogglePayload(BaseModel):
    enabled: bool


class TelemetryStartPayload(BaseModel):
    game_id: int
    preset_applied: str = ""


class SteamApiKeyPayload(BaseModel):
    api_key: str
    steam_id64: str
    auto_sync: bool = False


class PsnConnectPayload(BaseModel):
    npsso: str = ""
    online_id: str = ""
    auth_mode: str = "npsso"  # 'npsso' | 'popup' | 'public_id'
    auto_sync: bool = True
    persist_npsso_in_db: bool = True


class CloudSignupPayload(BaseModel):
    email: str
    password: str
    username: str


class CloudLoginPayload(BaseModel):
    email: str
    password: str


class CloudPublishPayload(BaseModel):
    is_public: Optional[bool] = None


def create_app(
    db_path: Optional[Path] = None, run_startup_enrichment: bool = True
) -> FastAPI:
    app = FastAPI(title="TrophyHub Local Backend", version="2.0.7")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:18472",
            "http://localhost:18472",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "null",
        ],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    local_api_token = os.environ.get("TROPHYHUB_LOCAL_TOKEN", "").strip()

    @app.middleware("http")
    async def verify_local_api_token(request: Request, call_next: Any) -> Any:
        if (
            local_api_token
            and request.method != "OPTIONS"
            and request.url.path.startswith("/api/")
            and request.url.path != "/api/health"
        ):
            provided = request.headers.get("X-TrophyHub-Token", "")
            if provided != local_api_token:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Acesso local não autorizado."},
                )
        return await call_next(request)

    db = Database(db_path=db_path)
    cover_manager = CoverManager()
    sync_service = SyncService(db=db, cover_manager=cover_manager)
    store_discovery = SteamStoreDiscoveryService()
    cloud_service = CloudProfileService(db=db)
    telemetry_service = TelemetryService(
        db=db,
        on_session_stopped=lambda gid: sync_service.refresh_single_game_with_diff(gid),
    )
    store_token_holder = {"token": ""}

    if run_startup_enrichment:
        sync_service.enrich_existing_library_async()
        sync_service.start_auto_sync_watcher(
            is_game_running_fn=telemetry_service.is_recording,
            interval_seconds=600,
        )

    # Disponibiliza serviços no state do FastAPI (útil para testes)
    app.state.db = db
    app.state.cover_manager = cover_manager
    app.state.sync_service = sync_service

    COVERS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    PROFILE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    app.mount(
        "/covers",
        StaticFiles(directory=str(COVERS_CACHE_DIR)),
        name="covers",
    )
    app.mount(
        "/profile-media",
        StaticFiles(directory=str(PROFILE_MEDIA_DIR)),
        name="profile-media",
    )

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "games_count": db.count_games(),
            "sync": sync_service.get_sync_state(),
        }

    @app.get("/api/bootstrap")
    def bootstrap() -> dict[str, Any]:
        games = [g.to_dict() for g in db.list_games()]
        stats = db.get_dashboard_stats()
        local_accounts = detect_local_steam_accounts()
        steam_path = get_steam_install_path()

        return {
            "games": games,
            "stats": stats,
            "profile": db.get_profile(),
            "wishlist_appids": sorted(db.get_wishlist_appids()),
            "has_mock_games": db.has_mock_games(),
            "platforms": SUPPORTED_MANUAL_PLATFORMS,
            "sync": sync_service.get_sync_state(),
            "connectors": sync_service.list_connectors_info(),
            "steam": {
                "steam_id64": db.get_setting("steam_id64", ""),
                "persona_name": db.get_setting("steam_persona", ""),
                "auth_mode": sync_service.steam.auth_mode,
                "has_api_key": bool(db.get_setting("steam_api_key", "")),
                "has_active_session": bool(sync_service.steam.access_token),
                "last_sync": db.get_setting("last_sync", ""),
                "steam_client_detected": steam_path is not None,
                "local_accounts": local_accounts,
            },
            "psn": {
                "connected": sync_service.psn.is_configured(),
                "online_id": db.get_setting("psn_online_id", ""),
                "auth_mode": db.get_setting("psn_auth_mode", ""),
                "has_npsso": bool(sync_service.psn.npsso),
                "last_sync": db.get_setting("last_sync_psn", ""),
            },
            "cloud": cloud_service.get_status(),
            "backups_count": len(db.list_backups()),
        }

    @app.get("/api/games")
    def list_games() -> list[dict[str, Any]]:
        return [g.to_dict() for g in db.list_games()]

    @app.get("/api/games/{game_id}")
    def get_game_detail(
        game_id: int, auto_sync_achievements: bool = True
    ) -> dict[str, Any]:
        game = db.get_game(game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")

        # Se for um jogo PSN ainda sem banner 4K (hero_url), busca sob demanda rapidamente
        if (
            game.source == "psn"
            and not game.hero_url
            and game.platform_title_id
            and sync_service.psn.npsso
        ):
            if sync_service.enrich_psn_media_for_game(game_id):
                game = db.get_game(game_id) or game

        # Se for um jogo da Steam ou PSN ainda sem conquistas/troféus sincronizados,
        # tenta buscar sob demanda rapidamente (< 1s)
        if (
            auto_sync_achievements
            and game.total_achievements == 0
            and not game.achievements_synced
            and (
                (game.source == "steam" and sync_service.steam.steam_id64)
                or (game.source == "psn" and sync_service.psn.npsso)
            )
        ):
            synced = sync_service.refresh_single_game_achievements(game_id)
            if synced > 0:
                game = db.get_game(game_id) or game

        achievements = [a.to_dict() for a in db.list_achievements(game_id)]
        return {
            "game": game.to_dict(),
            "achievements": achievements,
        }

    @app.post("/api/games/{game_id}/sync-achievements")
    def force_sync_game_achievements(game_id: int) -> dict[str, Any]:
        game = db.get_game(game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")
        count = sync_service.refresh_single_game_achievements(game_id)
        updated_game = db.get_game(game_id)
        achievements = [a.to_dict() for a in db.list_achievements(game_id)]
        return {
            "synced_count": count,
            "game": updated_game.to_dict() if updated_game else game.to_dict(),
            "achievements": achievements,
        }

    @app.patch("/api/games/{game_id}")
    def update_game(game_id: int, payload: GamePatchPayload) -> dict[str, Any]:
        game = db.get_game(game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")

        if payload.play_status is not None:
            if payload.play_status not in VALID_PLAY_STATUSES:
                raise HTTPException(status_code=400, detail="play_status inválido.")
            db.update_game_status(game_id, payload.play_status)

        if payload.is_favorite is not None:
            db.update_game_favorite(game_id, payload.is_favorite)

        if payload.personal_notes is not None or payload.guide_links is not None:
            notes = (
                payload.personal_notes
                if payload.personal_notes is not None
                else game.personal_notes
            )
            guides = (
                payload.guide_links
                if payload.guide_links is not None
                else game.guide_links
            )
            db.update_game_notes_and_guides(game_id, notes, guides)

        if (
            payload.playtime_hours is not None
            or payload.manual_progress_pct is not None
            or payload.launch_target is not None
        ):
            mins = (
                int(round(max(0.0, payload.playtime_hours) * 60))
                if payload.playtime_hours is not None
                else game.playtime_minutes
            )
            pct = (
                payload.manual_progress_pct
                if payload.manual_progress_pct is not None
                else game.manual_progress_pct
            )
            db.update_manual_game_meta(
                game_id=game_id,
                title=game.title,
                platform_label=game.platform_label,
                playtime_minutes=mins,
                manual_progress_pct=pct,
                launch_target=payload.launch_target,
            )

        sync_service.bump_version()
        updated = db.get_game(game_id)
        return {"game": updated.to_dict() if updated else game.to_dict()}

    @app.delete("/api/games/{game_id}")
    def delete_game(game_id: int) -> dict[str, Any]:
        db.delete_game(game_id)
        sync_service.bump_version()
        return {"deleted": True}

    @app.post("/api/games/manual")
    async def create_manual_game(
        title: str = Form(...),
        platform_label: str = Form("PS5"),
        playtime_hours: float = Form(0.0),
        play_status: str = Form("playing"),
        manual_progress_pct: Optional[float] = Form(None),
        raw_achievements_lines: str = Form(""),
        personal_notes: str = Form(""),
        guide_links: str = Form(""),
        launch_target: str = Form(""),
        cover_file: Optional[UploadFile] = File(None),
    ) -> dict[str, Any]:
        if not title.strip():
            raise HTTPException(status_code=400, detail="Informe o título do jogo.")

        cover_bytes: Optional[bytes] = None
        if cover_file is not None:
            cover_bytes = await cover_file.read()

        game_id = sync_service.manual.create_manual_game(
            title=title,
            platform_label=platform_label,
            playtime_hours=playtime_hours,
            play_status=play_status,
            manual_progress_pct=manual_progress_pct,
            raw_achievements_lines=raw_achievements_lines,
            uploaded_cover_bytes=cover_bytes,
            personal_notes=personal_notes,
            guide_links=guide_links,
            launch_target=launch_target,
        )
        sync_service.bump_version()
        created = db.get_game(game_id)
        return {"game": created.to_dict() if created else {"id": game_id}}

    @app.post("/api/games/{game_id}/achievements")
    def create_manual_achievement(
        game_id: int, payload: AddAchievementPayload
    ) -> dict[str, Any]:
        game = db.get_game(game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")
        if not payload.name.strip():
            raise HTTPException(status_code=400, detail="Informe o nome do troféu.")
        ach = db.add_manual_achievement(
            game_id=game_id,
            name=payload.name,
            description=payload.description,
            unlocked=payload.unlocked,
            is_missable=payload.is_missable,
        )
        sync_service.bump_version()
        updated_game = db.get_game(game_id)
        return {
            "achievement": ach.to_dict(),
            "game": updated_game.to_dict() if updated_game else game.to_dict(),
        }

    @app.patch("/api/achievements/{achievement_id}")
    def patch_achievement(
        achievement_id: int, payload: AchievementPatchPayload
    ) -> dict[str, Any]:
        updated = None
        if payload.is_missable is not None:
            updated = db.toggle_achievement_flag(
                achievement_id, "is_missable", payload.is_missable
            )
        if payload.is_focused is not None:
            updated = db.toggle_achievement_flag(
                achievement_id, "is_focused", payload.is_focused
            )
        if payload.unlocked is not None:
            updated = db.toggle_achievement_flag(
                achievement_id, "unlocked", payload.unlocked
            )
        if not updated:
            raise HTTPException(status_code=404, detail="Conquista não encontrada.")

        sync_service.bump_version()
        parent_game = db.get_game(updated.game_id)
        return {
            "achievement": updated.to_dict(),
            "game": parent_game.to_dict() if parent_game else None,
        }

    # ------------------------------------------------------------------
    # Autenticação Steam (1-Clique GOG-Style + Detecção Local + API Key)
    # ------------------------------------------------------------------

    @app.get("/api/auth/steam/local")
    def get_local_steam_info() -> dict[str, Any]:
        steam_dir = get_steam_install_path()
        accounts = detect_local_steam_accounts()
        installed = detect_installed_steam_games()
        return {
            "detected": steam_dir is not None,
            "steam_path": str(steam_dir) if steam_dir else "",
            "accounts": accounts,
            "installed_games_count": len(installed),
        }

    @app.post("/api/auth/steam/session")
    def connect_steam_session(payload: SteamSessionPayload) -> dict[str, Any]:
        if not payload.steam_id64.isdigit() or len(payload.steam_id64) != 17:
            raise HTTPException(status_code=400, detail="SteamID64 inválido.")

        sync_service.set_steam_session(
            steam_id64=payload.steam_id64,
            access_token=payload.access_token,
            persona_name=payload.persona_name,
        )
        if payload.store_access_token.strip():
            store_token_holder["token"] = payload.store_access_token.strip()
        started = False
        if payload.auto_sync:
            started = sync_service.start_sync_async("steam")

        return {
            "connected": True,
            "steam_id64": payload.steam_id64,
            "persona_name": payload.persona_name,
            "auth_mode": sync_service.steam.auth_mode,
            "sync_started": started,
        }

    @app.post("/api/auth/steam/apikey")
    def save_steam_apikey(payload: SteamApiKeyPayload) -> dict[str, Any]:
        db.set_setting("steam_api_key", payload.api_key.strip())
        db.set_setting("steam_id64", payload.steam_id64.strip())
        if payload.api_key.strip():
            db.set_setting("steam_auth_mode", "api_key")
        sync_service.reload_credentials()
        ok, msg = sync_service.steam.validate_credentials()

        started = False
        if ok and payload.auto_sync:
            started = sync_service.start_sync_async("steam")

        return {"valid": ok, "message": msg, "sync_started": started}

    @app.post("/api/auth/steam/disconnect")
    def disconnect_steam() -> dict[str, Any]:
        store_token_holder["token"] = ""
        sync_service.disconnect_steam()
        return {"disconnected": True}

    # ------------------------------------------------------------------
    # Sincronização, Backups e Mock Data
    # ------------------------------------------------------------------

    @app.post("/api/auth/psn/connect")
    def connect_psn(payload: PsnConnectPayload) -> dict[str, Any]:
        npsso = payload.npsso.strip()
        online_id = payload.online_id.strip()
        mode = payload.auth_mode.strip() or ("npsso" if npsso else "public_id")

        if not npsso and not online_id:
            raise HTTPException(
                status_code=400,
                detail="Informe o código NPSSO ou um PSN Online ID público.",
            )

        # Valida credenciais usando o conector antes de salvar definitivamente
        from connectors.psn_connector import PSNConnector

        effective_npsso = npsso or (
            sync_service.psn.npsso if mode == "public_id" else ""
        )
        tester = PSNConnector(
            npsso=effective_npsso, online_id=online_id, auth_mode=mode
        )
        ok, msg = tester.validate_credentials()
        if not ok:
            return {"valid": False, "message": msg, "sync_started": False}

        resolved_id = tester.online_id or online_id
        sync_service.set_psn_session(
            npsso=effective_npsso,
            online_id=resolved_id,
            auth_mode=mode,
            persist_npsso_in_db=bool(effective_npsso and payload.persist_npsso_in_db),
        )
        if not payload.persist_npsso_in_db:
            # Remove qualquer NPSSO antigo em texto puro do SQLite quando protegido via DPAPI
            db.set_setting("psn_npsso", "")
        started = sync_service.start_sync_async("psn") if payload.auto_sync else False
        sync_service.bump_version()
        return {
            "valid": True,
            "message": msg,
            "online_id": resolved_id,
            "sync_started": started,
        }

    @app.post("/api/auth/psn/disconnect")
    def disconnect_psn() -> dict[str, Any]:
        sync_service.disconnect_psn()
        return {"disconnected": True}

    @app.post("/api/sync/start")
    def start_sync(source: str = "all") -> dict[str, Any]:
        started = sync_service.start_sync_async(source)
        return {"started": started, "sync": sync_service.get_sync_state()}

    @app.get("/api/sync/status")
    def get_sync_status() -> dict[str, Any]:
        return sync_service.get_sync_state()

    @app.post("/api/sync/auto-toggle")
    def toggle_auto_sync(payload: TelemetryTogglePayload) -> dict[str, Any]:
        return sync_service.set_auto_sync_enabled(payload.enabled)

    @app.post("/api/sync/check-now")
    def check_incremental_now() -> dict[str, Any]:
        updated = sync_service.run_incremental_sync()
        return {"updated_games": updated, "sync": sync_service.get_sync_state()}

    @app.post("/api/backups/create")
    def create_backup() -> dict[str, Any]:
        path = db.create_backup(tag="manual")
        return {
            "created": True,
            "filename": path.name,
            "backups_count": len(db.list_backups()),
        }

    @app.post("/api/backups/open-folder")
    def open_data_folder() -> dict[str, Any]:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        if hasattr(os, "startfile"):
            os.startfile(str(DATA_DIR))
        return {"opened": True, "path": str(DATA_DIR)}

    @app.post("/api/mock/seed")
    def load_mock() -> dict[str, Any]:
        count = seed_mock_data(db)
        sync_service.enrich_existing_library_async()
        sync_service.bump_version()
        return {"seeded": count}

    @app.delete("/api/mock")
    def clear_mock() -> dict[str, Any]:
        removed = db.clear_mock_games()
        sync_service.bump_version()
        return {"removed": removed}

    # ------------------------------------------------------------------
    # Perfil Customizado (Avatar, Banner, Nick, Bio e Cores Dinâmicas)
    # ------------------------------------------------------------------

    @app.get("/api/profile")
    def get_profile() -> dict[str, Any]:
        return {"profile": db.get_profile()}

    @app.patch("/api/profile")
    def update_profile(payload: ProfilePatchPayload) -> dict[str, Any]:
        if payload.nickname is not None:
            db.set_setting("profile_nickname", payload.nickname.strip())
        if payload.title_badge is not None:
            db.set_setting("profile_title_badge", payload.title_badge.strip())
        if payload.bio is not None:
            db.set_setting("profile_bio", payload.bio.strip())
        if payload.accent_color is not None:
            db.set_setting("profile_accent_color", payload.accent_color.strip())
        sync_service.bump_version()
        return {"profile": db.get_profile()}

    @app.post("/api/profile/media")
    async def upload_profile_media(
        kind: str = Form(...),
        file: UploadFile = File(...),
    ) -> dict[str, Any]:
        if kind not in {"avatar", "banner"}:
            raise HTTPException(status_code=400, detail="kind deve ser 'avatar' ou 'banner'.")
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Arquivo de imagem vazio.")
        filename, color = cover_manager.save_profile_media(data, kind)
        if kind == "avatar":
            db.set_setting("profile_avatar_file", filename)
            db.set_setting("profile_secondary_color", color)
            if not db.get_setting("profile_accent_color", ""):
                db.set_setting("profile_accent_color", color)
        else:
            db.set_setting("profile_banner_file", filename)
            db.set_setting("profile_accent_color", color)
        sync_service.bump_version()
        return {"profile": db.get_profile(), "extracted_color": color}

    # ------------------------------------------------------------------
    # Descoberta Steam: Promoções (com menor preço histórico) & Lançamentos
    # ------------------------------------------------------------------

    @app.get("/api/store/deals")
    def get_store_deals(refresh: bool = False) -> dict[str, Any]:
        deals = store_discovery.get_top_deals(force_refresh=refresh)
        return {"deals": deals, "count": len(deals)}

    @app.get("/api/store/releases")
    def get_store_releases(refresh: bool = False) -> dict[str, Any]:
        calendar = store_discovery.get_release_calendar(force_refresh=refresh)
        return calendar

    @app.get("/api/store/app/{appid}")
    def get_store_app(appid: int) -> dict[str, Any]:
        detail = store_discovery.get_store_app_details(appid)
        if not detail:
            raise HTTPException(
                status_code=404,
                detail="Não foi possível carregar os detalhes deste jogo na Steam.",
            )
        in_wishlist = appid in db.get_wishlist_appids()
        owned_game_id = db.find_game_by_steam_appid(appid)
        return {
            "app": detail,
            "in_wishlist": in_wishlist,
            "owned_game_id": owned_game_id,
            "steam_wishlist_sync_ready": bool(store_token_holder["token"]),
        }

    # ------------------------------------------------------------------
    # Lista de Desejos (SQLite Local + Sincronização Oficial Steam)
    # ------------------------------------------------------------------

    @app.get("/api/wishlist")
    def list_wishlist() -> dict[str, Any]:
        items = db.list_wishlist()
        return {
            "items": items,
            "count": len(items),
            "steam_wishlist_sync_ready": bool(store_token_holder["token"]),
        }

    @app.post("/api/wishlist/{appid}")
    def add_wishlist_item(
        appid: int, payload: WishlistAddPayload
    ) -> dict[str, Any]:
        steam_synced = False
        token = store_token_holder["token"] or sync_service.steam.access_token
        if token:
            steam_synced = store_discovery.steam_wishlist_add(appid, token)

        title = payload.title
        header_url = payload.header_url
        poster_url = payload.poster_url
        dominant_color = payload.dominant_color
        final_price = payload.final_price
        original_price = payload.original_price
        discount_pct = payload.discount_pct
        is_hist_low = payload.is_historical_low

        if not title:
            detail = store_discovery.get_store_app_details(appid)
            if detail:
                title = detail["title"]
                header_url = header_url or detail["header_url"]
                poster_url = poster_url or detail["poster_url"]
                dominant_color = dominant_color or detail["dominant_color"]
                final_price = final_price or detail["final_price"]
                original_price = original_price or detail["original_price"]
                discount_pct = discount_pct or detail["discount_pct"]
                is_hist_low = is_hist_low or detail["is_historical_low"]

        saved = db.upsert_wishlist_item(
            appid=appid,
            title=title,
            header_url=header_url,
            poster_url=poster_url,
            dominant_color=dominant_color,
            final_price=final_price,
            original_price=original_price,
            discount_pct=discount_pct,
            is_historical_low=is_hist_low,
            synced_to_steam=steam_synced,
        )
        sync_service.bump_version()
        return {
            "item": saved,
            "synced_to_steam": steam_synced,
        }

    @app.delete("/api/wishlist/{appid}")
    def delete_wishlist_item(appid: int) -> dict[str, Any]:
        steam_removed = False
        token = store_token_holder["token"] or sync_service.steam.access_token
        if token:
            steam_removed = store_discovery.steam_wishlist_remove(appid, token)
        db.remove_from_wishlist(appid)
        sync_service.bump_version()
        return {"removed": True, "synced_to_steam": steam_removed}

    @app.post("/api/wishlist/import-steam")
    def import_steam_wishlist() -> dict[str, Any]:
        steam_id = db.get_setting("steam_id64", "")
        if not steam_id:
            raise HTTPException(
                status_code=400, detail="Conecte sua conta Steam antes de importar."
            )
        token = store_token_holder["token"] or sync_service.steam.access_token
        items = store_discovery.fetch_steam_wishlist_items(steam_id, token)
        for it in items:
            db.upsert_wishlist_item(
                appid=it["appid"],
                title=it["title"],
                header_url=it["header_url"],
                poster_url=it["poster_url"],
                final_price=it["final_price"],
                original_price=it["original_price"],
                discount_pct=it["discount_pct"],
                synced_to_steam=True,
            )
        sync_service.bump_version()
        return {"imported": len(items), "items": db.list_wishlist()}

    # ------------------------------------------------------------------
    # Perfis Sociais na Nuvem (Supabase Auth + Postgres + Storage)
    # ------------------------------------------------------------------

    @app.get("/api/cloud/status")
    def get_cloud_status() -> dict[str, Any]:
        return cloud_service.get_status()

    @app.post("/api/cloud/auth/signup")
    def cloud_signup(payload: CloudSignupPayload) -> dict[str, Any]:
        res = cloud_service.signup(payload.email, payload.password, payload.username)
        if res.get("ok"):
            sync_service.bump_version()
        return res

    @app.post("/api/cloud/auth/login")
    def cloud_login(payload: CloudLoginPayload) -> dict[str, Any]:
        res = cloud_service.login(payload.email, payload.password)
        if res.get("ok"):
            sync_service.bump_version()
        return res

    @app.post("/api/cloud/auth/logout")
    def cloud_logout() -> dict[str, Any]:
        cloud_service.logout()
        sync_service.bump_version()
        return {"ok": True, "status": cloud_service.get_status()}

    @app.post("/api/cloud/profile/publish")
    def cloud_publish(payload: CloudPublishPayload) -> dict[str, Any]:
        res = cloud_service.publish_profile(is_public=payload.is_public)
        if res.get("ok"):
            sync_service.bump_version()
        return res

    @app.get("/api/cloud/profiles/search")
    def cloud_search_profiles(q: str = "") -> dict[str, Any]:
        items = cloud_service.search_profiles(q)
        return {"profiles": items, "count": len(items)}

    @app.get("/api/cloud/profiles/{username}")
    def cloud_get_profile(username: str) -> dict[str, Any]:
        prof = cloud_service.get_public_profile(username)
        if not prof:
            raise HTTPException(status_code=404, detail="Perfil não encontrado.")
        return {"profile": prof}

    @app.get("/api/cloud/friends")
    def cloud_list_friends() -> dict[str, Any]:
        friends = cloud_service.list_friends()
        return {"friends": friends, "count": len(friends)}

    @app.post("/api/cloud/friends/{friend_id}")
    def cloud_follow_friend(friend_id: str) -> dict[str, Any]:
        return cloud_service.follow_friend(friend_id)

    @app.delete("/api/cloud/friends/{friend_id}")
    def cloud_unfollow_friend(friend_id: str) -> dict[str, Any]:
        return cloud_service.unfollow_friend(friend_id)

    # ------------------------------------------------------------------
    # Telemetria de Desempenho (100% Anti-Cheat Safe — somente leitura)
    # ------------------------------------------------------------------

    @app.get("/api/system/hardware")
    def get_hardware() -> dict[str, Any]:
        return {
            "hardware": get_system_hardware(),
            "telemetry": telemetry_service.get_live_snapshot(),
        }

    @app.get("/api/games/{game_id}/telemetry")
    def get_game_telemetry(game_id: int) -> dict[str, Any]:
        game = db.get_game(game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")
        return {
            "sessions": db.list_telemetry_sessions(game_id, limit=12),
            "live": telemetry_service.get_live_snapshot(),
        }

    @app.get("/api/telemetry/live")
    def get_telemetry_live() -> dict[str, Any]:
        return telemetry_service.get_live_snapshot()

    @app.post("/api/telemetry/toggle")
    def toggle_telemetry(payload: TelemetryTogglePayload) -> dict[str, Any]:
        return telemetry_service.set_enabled(payload.enabled)

    @app.post("/api/telemetry/session/start")
    def start_telemetry_session(payload: TelemetryStartPayload) -> dict[str, Any]:
        game = db.get_game(payload.game_id)
        if not game:
            raise HTTPException(status_code=404, detail="Jogo não encontrado.")
        return telemetry_service.start_session(
            game.id, game.title, payload.preset_applied
        )

    @app.post("/api/telemetry/session/stop")
    def stop_telemetry_session() -> dict[str, Any]:
        saved = telemetry_service.stop_session()
        return {"saved": saved is not None, "session": saved}

    desktop_dist = Path(__file__).resolve().parent.parent / "desktop" / "dist"
    if desktop_dist.exists():
        app.mount(
            "/",
            StaticFiles(directory=str(desktop_dist), html=True),
            name="frontend",
        )

    return app


app = create_app(
    run_startup_enrichment=os.environ.get("TROPHYHUB_SKIP_STARTUP_ENRICH") != "1"
)


def main() -> None:
    import sys

    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    parser = argparse.ArgumentParser(description="TrophyHub FastAPI Local Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18472)
    args = parser.parse_args()
    is_frozen = getattr(sys, "frozen", False)
    uvicorn.run(
        app,
        host=args.host,
        port=args.port,
        log_level="warning",
        log_config=None if is_frozen else uvicorn.config.LOGGING_CONFIG,
    )


if __name__ == "__main__":
    main()

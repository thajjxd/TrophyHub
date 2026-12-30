"""
Camada de persistência local em SQLite para o TrophyHub v2.
Inclui migração automática não-destrutiva para bancos existentes, suporte a
cor dominante da capa, status de progresso (backlog), detecção de jogos instalados
e backups locais (.db + .json).
"""

from contextlib import contextmanager
from datetime import datetime
import json
import os
from pathlib import Path
import sqlite3
import sys
from typing import Any, Iterator, Optional

from core.models import (
    VALID_PLAY_STATUSES,
    AchievementDTO,
    AchievementRecord,
    GameDTO,
    GameRecord,
)


BASE_DIR = (
    Path(sys.executable).resolve().parent
    if getattr(sys, "frozen", False)
    else Path(__file__).resolve().parent.parent
)
_env_data_dir = os.environ.get("TROPHYHUB_DATA_DIR", "").strip()
DATA_DIR = Path(_env_data_dir) if _env_data_dir else (BASE_DIR / "data")
BACKUPS_DIR = DATA_DIR / "backups"
COVERS_CACHE_DIR = DATA_DIR / "cache" / "covers"
PROFILE_MEDIA_DIR = DATA_DIR / "cache" / "profile"
DEFAULT_DB_PATH = DATA_DIR / "trophyhub.db"


class Database:
    """Gerenciador do banco SQLite local do TrophyHub."""

    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        COVERS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        PROFILE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        self._init_and_migrate_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=20.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_and_migrate_schema(self) -> None:
        """Cria tabelas e aplica migrações incrementais preservando dados existentes."""
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS games (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    external_id TEXT NOT NULL,
                    source TEXT NOT NULL,
                    platform_label TEXT NOT NULL,
                    title TEXT NOT NULL,
                    playtime_minutes INTEGER NOT NULL DEFAULT 0,
                    cover_url TEXT NOT NULL DEFAULT '',
                    cover_local_path TEXT NOT NULL DEFAULT '',
                    dominant_color TEXT NOT NULL DEFAULT '',
                    play_status TEXT NOT NULL DEFAULT 'backlog',
                    is_installed INTEGER NOT NULL DEFAULT 0,
                    launch_target TEXT NOT NULL DEFAULT '',
                    achievements_synced INTEGER NOT NULL DEFAULT 0,
                    last_played_at TEXT,
                    manual_progress_pct REAL,
                    personal_notes TEXT NOT NULL DEFAULT '',
                    guide_links TEXT NOT NULL DEFAULT '',
                    is_mock INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(source, external_id)
                );

                CREATE TABLE IF NOT EXISTS achievements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    external_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    icon_url TEXT NOT NULL DEFAULT '',
                    unlocked INTEGER NOT NULL DEFAULT 0,
                    unlock_time TEXT,
                    is_missable INTEGER NOT NULL DEFAULT 0,
                    is_focused INTEGER NOT NULL DEFAULT 0,
                    rarity_pct REAL,
                    FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
                    UNIQUE(game_id, external_id)
                );

                CREATE INDEX IF NOT EXISTS idx_games_source ON games(source);
                CREATE INDEX IF NOT EXISTS idx_achievements_game ON achievements(game_id);

                CREATE TABLE IF NOT EXISTS wishlist (
                    appid INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    header_url TEXT NOT NULL DEFAULT '',
                    poster_url TEXT NOT NULL DEFAULT '',
                    dominant_color TEXT NOT NULL DEFAULT '',
                    final_price TEXT NOT NULL DEFAULT '',
                    original_price TEXT NOT NULL DEFAULT '',
                    discount_pct INTEGER NOT NULL DEFAULT 0,
                    is_historical_low INTEGER NOT NULL DEFAULT 0,
                    synced_to_steam INTEGER NOT NULL DEFAULT 0,
                    added_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS telemetry_sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT NOT NULL,
                    duration_seconds INTEGER NOT NULL DEFAULT 0,
                    avg_fps REAL,
                    low_1_pct REAL,
                    avg_frametime_ms REAL,
                    avg_gpu_usage REAL,
                    max_gpu_temp REAL,
                    avg_cpu_usage REAL,
                    peak_vram_mb REAL,
                    peak_ram_mb REAL,
                    preset_applied TEXT NOT NULL DEFAULT '',
                    samples_json TEXT NOT NULL DEFAULT '[]',
                    FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_telemetry_game ON telemetry_sessions(game_id);
                """
            )

            # Migração não-destrutiva para colunas adicionadas na v2
            existing_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(games)").fetchall()
            }
            new_columns = [
                ("dominant_color", "TEXT NOT NULL DEFAULT ''"),
                ("play_status", "TEXT NOT NULL DEFAULT 'backlog'"),
                ("is_installed", "INTEGER NOT NULL DEFAULT 0"),
                ("is_favorite", "INTEGER NOT NULL DEFAULT 0"),
                ("launch_target", "TEXT NOT NULL DEFAULT ''"),
                ("achievements_synced", "INTEGER NOT NULL DEFAULT 0"),
                ("hero_url", "TEXT NOT NULL DEFAULT ''"),
                ("logo_url", "TEXT NOT NULL DEFAULT ''"),
                ("platform_title_id", "TEXT NOT NULL DEFAULT ''"),
            ]
            migrated_play_status = False
            for col_name, col_def in new_columns:
                if col_name not in existing_cols:
                    conn.execute(
                        f"ALTER TABLE games ADD COLUMN {col_name} {col_def}"
                    )
                    if col_name == "play_status":
                        migrated_play_status = True

            if migrated_play_status:
                # Sugere 'playing' para os 6 jogos mais recentemente jogados com horas > 0
                conn.execute(
                    """
                    UPDATE games
                    SET play_status = 'playing'
                    WHERE id IN (
                        SELECT id FROM games
                        WHERE playtime_minutes >= 30 AND last_played_at IS NOT NULL
                        ORDER BY last_played_at DESC
                        LIMIT 6
                    )
                    """
                )

    # ------------------------------------------------------------------
    # Configurações (Settings)
    # ------------------------------------------------------------------

    def get_setting(self, key: str, default: str = "") -> str:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value FROM settings WHERE key = ?", (key,)
            ).fetchone()
            return row["value"] if row else default

    def set_setting(self, key: str, value: str) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO settings (key, value)
                VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (key, value),
            )

    def get_all_settings(self) -> dict[str, str]:
        with self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
            return {r["key"]: r["value"] for r in rows}

    # ------------------------------------------------------------------
    # Jogos (Games)
    # ------------------------------------------------------------------

    def count_games(self, include_mock: bool = True) -> int:
        query = "SELECT COUNT(*) AS c FROM games"
        if not include_mock:
            query += " WHERE is_mock = 0"
        with self._connect() as conn:
            row = conn.execute(query).fetchone()
            return int(row["c"]) if row else 0

    def has_mock_games(self) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT COUNT(*) AS c FROM games WHERE is_mock = 1"
            ).fetchone()
            return bool(row and row["c"] > 0)

    def clear_mock_games(self) -> int:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM games WHERE is_mock = 1")
            return cur.rowcount

    def upsert_game(self, dto: GameDTO) -> int:
        """
        Insere ou atualiza um jogo preservando notas pessoais, links de guias,
        status de backlog escolhido pelo usuário e cor dominante já extraída.
        """
        now = datetime.now().isoformat(timespec="seconds")
        status = (
            dto.play_status
            if dto.play_status in VALID_PLAY_STATUSES
            else "backlog"
        )
        ach_synced = 1 if (dto.achievements_synced or bool(dto.achievements)) else 0

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO games (
                    external_id, source, platform_label, title, playtime_minutes,
                    cover_url, cover_local_path, dominant_color, play_status,
                    is_installed, launch_target, achievements_synced,
                    last_played_at, manual_progress_pct, personal_notes,
                    guide_links, is_mock, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(source, external_id) DO UPDATE SET
                    platform_label = excluded.platform_label,
                    title = excluded.title,
                    playtime_minutes = excluded.playtime_minutes,
                    cover_url = CASE
                        WHEN excluded.cover_url != '' THEN excluded.cover_url
                        ELSE games.cover_url
                    END,
                    cover_local_path = CASE
                        WHEN excluded.cover_local_path != '' THEN excluded.cover_local_path
                        ELSE games.cover_local_path
                    END,
                    dominant_color = CASE
                        WHEN excluded.dominant_color != '' THEN excluded.dominant_color
                        ELSE games.dominant_color
                    END,
                    is_installed = excluded.is_installed,
                    launch_target = CASE
                        WHEN excluded.launch_target != '' THEN excluded.launch_target
                        ELSE games.launch_target
                    END,
                    achievements_synced = CASE
                        WHEN excluded.achievements_synced = 1 THEN 1
                        ELSE games.achievements_synced
                    END,
                    last_played_at = COALESCE(excluded.last_played_at, games.last_played_at),
                    manual_progress_pct = COALESCE(excluded.manual_progress_pct, games.manual_progress_pct),
                    personal_notes = CASE
                        WHEN games.personal_notes != '' THEN games.personal_notes
                        ELSE excluded.personal_notes
                    END,
                    guide_links = CASE
                        WHEN games.guide_links != '' THEN games.guide_links
                        ELSE excluded.guide_links
                    END,
                    is_mock = excluded.is_mock,
                    updated_at = excluded.updated_at
                """,
                (
                    dto.external_id,
                    dto.source,
                    dto.platform_label,
                    dto.title,
                    dto.playtime_minutes,
                    dto.cover_url,
                    dto.cover_local_path,
                    dto.dominant_color,
                    status,
                    1 if dto.is_installed else 0,
                    dto.launch_target,
                    ach_synced,
                    dto.last_played_at,
                    dto.manual_progress_pct,
                    dto.personal_notes,
                    dto.guide_links,
                    1 if dto.is_mock else 0,
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT id FROM games WHERE source = ? AND external_id = ?",
                (dto.source, dto.external_id),
            ).fetchone()
            game_id = int(row["id"])

            if dto.achievements:
                self._upsert_achievements_in_tx(conn, game_id, dto.achievements)

            return game_id

    def upsert_games_batch(self, dtos: list[GameDTO]) -> dict[str, int]:
        """Insere ou atualiza centenas de jogos em uma única transação rápida (< 50ms)."""
        now = datetime.now().isoformat(timespec="seconds")
        ext_to_id: dict[str, int] = {}
        with self._connect() as conn:
            for dto in dtos:
                status = (
                    dto.play_status
                    if dto.play_status in VALID_PLAY_STATUSES
                    else "backlog"
                )
                ach_synced = (
                    1 if (dto.achievements_synced or bool(dto.achievements)) else 0
                )
                conn.execute(
                    """
                    INSERT INTO games (
                        external_id, source, platform_label, title, playtime_minutes,
                        cover_url, cover_local_path, hero_url, logo_url, platform_title_id,
                        dominant_color, play_status, is_installed, launch_target,
                        achievements_synced, last_played_at, manual_progress_pct,
                        personal_notes, guide_links, is_mock, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(source, external_id) DO UPDATE SET
                        platform_label = excluded.platform_label,
                        title = excluded.title,
                        playtime_minutes = excluded.playtime_minutes,
                        cover_url = CASE
                            WHEN excluded.cover_url != '' THEN excluded.cover_url
                            ELSE games.cover_url
                        END,
                        cover_local_path = CASE
                            WHEN excluded.cover_local_path != '' THEN excluded.cover_local_path
                            ELSE games.cover_local_path
                        END,
                        hero_url = CASE
                            WHEN excluded.hero_url != '' THEN excluded.hero_url
                            ELSE games.hero_url
                        END,
                        logo_url = CASE
                            WHEN excluded.logo_url != '' THEN excluded.logo_url
                            ELSE games.logo_url
                        END,
                        platform_title_id = CASE
                            WHEN excluded.platform_title_id != '' THEN excluded.platform_title_id
                            ELSE games.platform_title_id
                        END,
                        dominant_color = CASE
                            WHEN excluded.dominant_color != '' THEN excluded.dominant_color
                            ELSE games.dominant_color
                        END,
                        is_installed = excluded.is_installed,
                        achievements_synced = CASE
                            WHEN excluded.achievements_synced = 1 THEN 1
                            ELSE games.achievements_synced
                        END,
                        last_played_at = COALESCE(excluded.last_played_at, games.last_played_at),
                        is_mock = excluded.is_mock,
                        updated_at = excluded.updated_at
                    """,
                    (
                        dto.external_id,
                        dto.source,
                        dto.platform_label,
                        dto.title,
                        dto.playtime_minutes,
                        dto.cover_url,
                        dto.cover_local_path,
                        dto.hero_url,
                        dto.logo_url,
                        dto.platform_title_id,
                        dto.dominant_color,
                        status,
                        1 if dto.is_installed else 0,
                        dto.launch_target,
                        ach_synced,
                        dto.last_played_at,
                        dto.manual_progress_pct,
                        dto.personal_notes,
                        dto.guide_links,
                        1 if dto.is_mock else 0,
                        now,
                        now,
                    ),
                )
                row = conn.execute(
                    "SELECT id FROM games WHERE source = ? AND external_id = ?",
                    (dto.source, dto.external_id),
                ).fetchone()
                gid = int(row["id"])
                ext_to_id[dto.external_id] = gid
                if dto.achievements:
                    self._upsert_achievements_in_tx(conn, gid, dto.achievements)

        return ext_to_id

    def _upsert_achievements_in_tx(
        self,
        conn: sqlite3.Connection,
        game_id: int,
        achievements: list[AchievementDTO],
    ) -> None:
        if not achievements:
            return

        # Preserva marcações manuais (Perdível / Em Foco) mesmo se o external_id mudar de caixa
        # (ex.: achievement_33 minúsculo -> ACHIEVEMENT_33 maiúsculo)
        existing_flags: dict[str, tuple[int, int]] = {}
        for ext_id, miss, foc in conn.execute(
            "SELECT external_id, is_missable, is_focused FROM achievements WHERE game_id = ?",
            (game_id,),
        ).fetchall():
            if miss or foc:
                key = str(ext_id or "").lower()
                prev_m, prev_f = existing_flags.get(key, (0, 0))
                existing_flags[key] = (max(prev_m, int(miss)), max(prev_f, int(foc)))

        rows_to_upsert = []
        valid_ids: list[str] = []
        for a in achievements:
            valid_ids.append(a.external_id)
            prev_m, prev_f = existing_flags.get(a.external_id.lower(), (0, 0))
            rows_to_upsert.append(
                (
                    game_id,
                    a.external_id,
                    a.name,
                    a.description,
                    a.icon_url,
                    1 if a.unlocked else 0,
                    a.unlock_time,
                    1 if (a.is_missable or prev_m) else 0,
                    1 if (a.is_focused or prev_f) else 0,
                    a.rarity_pct,
                )
            )

        conn.executemany(
            """
            INSERT INTO achievements (
                game_id, external_id, name, description, icon_url,
                unlocked, unlock_time, is_missable, is_focused, rarity_pct
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(game_id, external_id) DO UPDATE SET
                name = excluded.name,
                description = CASE
                    WHEN excluded.description != '' THEN excluded.description
                    ELSE achievements.description
                END,
                icon_url = CASE
                    WHEN excluded.icon_url != '' THEN excluded.icon_url
                    ELSE achievements.icon_url
                END,
                unlocked = excluded.unlocked,
                unlock_time = COALESCE(excluded.unlock_time, achievements.unlock_time),
                rarity_pct = COALESCE(excluded.rarity_pct, achievements.rarity_pct),
                is_missable = CASE
                    WHEN achievements.is_missable = 1 THEN 1
                    ELSE excluded.is_missable
                END,
                is_focused = CASE
                    WHEN achievements.is_focused = 1 THEN 1
                    ELSE excluded.is_focused
                END
            """,
            rows_to_upsert,
        )

        # Remove registros antigos/duplicados que não pertencem mais ao schema oficial
        placeholders = ",".join("?" for _ in valid_ids)
        conn.execute(
            f"DELETE FROM achievements WHERE game_id = ? AND external_id NOT IN ({placeholders})",
            [game_id, *valid_ids],
        )

    def upsert_achievements(
        self,
        game_id: int,
        achievements: list[AchievementDTO],
        mark_synced: bool = True,
    ) -> None:
        with self._connect() as conn:
            if achievements:
                self._upsert_achievements_in_tx(conn, game_id, achievements)
                total = len(achievements)
                unlocked = sum(1 for a in achievements if a.unlocked)
                if total > 0 and unlocked >= total:
                    conn.execute(
                        "UPDATE games SET play_status = 'platinum' WHERE id = ?",
                        (game_id,),
                    )
                elif total > 0 and unlocked < total:
                    conn.execute(
                        "UPDATE games SET play_status = 'playing' WHERE id = ? AND play_status = 'platinum'",
                        (game_id,),
                    )
            if mark_synced:
                conn.execute(
                    "UPDATE games SET achievements_synced = 1 WHERE id = ?",
                    (game_id,),
                )

    def update_game_visuals(
        self,
        game_id: int,
        cover_local_path: Optional[str] = None,
        dominant_color: Optional[str] = None,
        cover_url: Optional[str] = None,
        hero_url: Optional[str] = None,
        logo_url: Optional[str] = None,
    ) -> None:
        with self._connect() as conn:
            if cover_local_path is not None:
                conn.execute(
                    "UPDATE games SET cover_local_path = ? WHERE id = ?",
                    (cover_local_path, game_id),
                )
            if dominant_color is not None:
                conn.execute(
                    "UPDATE games SET dominant_color = ? WHERE id = ?",
                    (dominant_color, game_id),
                )
            if cover_url:
                conn.execute(
                    "UPDATE games SET cover_url = ? WHERE id = ?",
                    (cover_url, game_id),
                )
            if hero_url is not None:
                conn.execute(
                    "UPDATE games SET hero_url = ? WHERE id = ?",
                    (hero_url, game_id),
                )
            if logo_url is not None:
                conn.execute(
                    "UPDATE games SET logo_url = ? WHERE id = ?",
                    (logo_url, game_id),
                )

    def update_installed_flags(
        self, source: str, installed_external_ids: set[str]
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE games SET is_installed = 0 WHERE source = ?", (source,)
            )
            if installed_external_ids:
                placeholders = ",".join("?" for _ in installed_external_ids)
                conn.execute(
                    f"UPDATE games SET is_installed = 1 WHERE source = ? AND external_id IN ({placeholders})",
                    [source, *installed_external_ids],
                )

    def update_game_status(self, game_id: int, play_status: str) -> None:
        if play_status not in VALID_PLAY_STATUSES:
            raise ValueError(f"Status inválido: {play_status}")
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                "UPDATE games SET play_status = ?, updated_at = ? WHERE id = ?",
                (play_status, now, game_id),
            )

    def update_game_favorite(self, game_id: int, is_favorite: bool) -> None:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                "UPDATE games SET is_favorite = ?, updated_at = ? WHERE id = ?",
                (1 if is_favorite else 0, now, game_id),
            )

    def update_game_playtime(self, game_id: int, playtime_minutes: int) -> None:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                "UPDATE games SET playtime_minutes = ?, last_played_at = ?, updated_at = ? WHERE id = ?",
                (max(0, int(playtime_minutes)), now, now, game_id),
            )

    def get_profile(self) -> dict[str, Any]:
        """Retorna dados do perfil customizado do jogador (com fallback amigável)."""
        settings = self.get_all_settings()
        default_nick = settings.get("steam_persona") or "Jogador"
        avatar_file = settings.get("profile_avatar_file", "")
        banner_file = settings.get("profile_banner_file", "")

        avatar_url = (
            f"/profile-media/{avatar_file}"
            if avatar_file and (PROFILE_MEDIA_DIR / avatar_file).exists()
            else ""
        )
        banner_url = (
            f"/profile-media/{banner_file}"
            if banner_file and (PROFILE_MEDIA_DIR / banner_file).exists()
            else ""
        )

        return {
            "nickname": settings.get("profile_nickname") or default_nick,
            "title_badge": settings.get("profile_title_badge") or "Caçador de Platinas",
            "bio": settings.get("profile_bio") or "",
            "avatar_url": avatar_url,
            "banner_url": banner_url,
            "accent_color": settings.get("profile_accent_color") or "",
            "secondary_color": settings.get("profile_secondary_color") or "",
        }

    def update_game_notes_and_guides(
        self, game_id: int, personal_notes: str, guide_links: str
    ) -> None:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE games
                SET personal_notes = ?, guide_links = ?, updated_at = ?
                WHERE id = ?
                """,
                (personal_notes.strip(), guide_links.strip(), now, game_id),
            )

    def update_manual_game_meta(
        self,
        game_id: int,
        title: str,
        platform_label: str,
        playtime_minutes: int,
        manual_progress_pct: Optional[float],
        launch_target: Optional[str] = None,
    ) -> None:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE games
                SET title = ?, platform_label = ?, playtime_minutes = ?,
                    manual_progress_pct = ?,
                    launch_target = COALESCE(?, launch_target),
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    title.strip(),
                    platform_label.strip(),
                    max(0, playtime_minutes),
                    manual_progress_pct,
                    launch_target,
                    now,
                    game_id,
                ),
            )

    def delete_game(self, game_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM games WHERE id = ?", (game_id,))

    def list_games(self) -> list[GameRecord]:
        query = """
            SELECT
                g.*,
                COUNT(a.id) AS total_achievements,
                COALESCE(SUM(CASE WHEN a.unlocked = 1 THEN 1 ELSE 0 END), 0) AS unlocked_achievements
            FROM games g
            LEFT JOIN achievements a ON a.game_id = g.id
            GROUP BY g.id
            ORDER BY
                COALESCE(g.last_played_at, '') DESC,
                g.playtime_minutes DESC,
                g.title COLLATE NOCASE ASC
        """
        with self._connect() as conn:
            rows = conn.execute(query).fetchall()
            return [self._row_to_game(r) for r in rows]

    def get_game(self, game_id: int) -> Optional[GameRecord]:
        query = """
            SELECT
                g.*,
                COUNT(a.id) AS total_achievements,
                COALESCE(SUM(CASE WHEN a.unlocked = 1 THEN 1 ELSE 0 END), 0) AS unlocked_achievements
            FROM games g
            LEFT JOIN achievements a ON a.game_id = g.id
            WHERE g.id = ?
            GROUP BY g.id
        """
        with self._connect() as conn:
            row = conn.execute(query, (game_id,)).fetchone()
            return self._row_to_game(row) if row else None

    def _row_to_game(self, row: sqlite3.Row) -> GameRecord:
        keys = row.keys()
        return GameRecord(
            id=int(row["id"]),
            external_id=row["external_id"],
            source=row["source"],
            platform_label=row["platform_label"],
            title=row["title"],
            playtime_minutes=int(row["playtime_minutes"] or 0),
            cover_url=row["cover_url"] or "",
            cover_local_path=row["cover_local_path"] or "",
            dominant_color=(row["dominant_color"] if "dominant_color" in keys else "") or "",
            play_status=(row["play_status"] if "play_status" in keys else "backlog") or "backlog",
            is_installed=bool(row["is_installed"]) if "is_installed" in keys else False,
            is_favorite=bool(row["is_favorite"]) if "is_favorite" in keys else False,
            launch_target=(row["launch_target"] if "launch_target" in keys else "") or "",
            last_played_at=row["last_played_at"],
            manual_progress_pct=(
                float(row["manual_progress_pct"])
                if row["manual_progress_pct"] is not None
                else None
            ),
            personal_notes=row["personal_notes"] or "",
            guide_links=row["guide_links"] or "",
            is_mock=bool(row["is_mock"]),
            hero_url=(row["hero_url"] if "hero_url" in keys else "") or "",
            logo_url=(row["logo_url"] if "logo_url" in keys else "") or "",
            platform_title_id=(row["platform_title_id"] if "platform_title_id" in keys else "") or "",
            achievements_synced=bool(row["achievements_synced"]) if "achievements_synced" in keys else False,
            total_achievements=int(row["total_achievements"] or 0),
            unlocked_achievements=int(row["unlocked_achievements"] or 0),
        )

    # ------------------------------------------------------------------
    # Conquistas (Achievements)
    # ------------------------------------------------------------------

    def list_achievements(self, game_id: int) -> list[AchievementRecord]:
        query = """
            SELECT *
            FROM achievements
            WHERE game_id = ?
            ORDER BY
                is_focused DESC,
                unlocked ASC,
                is_missable DESC,
                id ASC
        """
        with self._connect() as conn:
            rows = conn.execute(query, (game_id,)).fetchall()
            return [self._row_to_achievement(r) for r in rows]

    def list_focused_achievements(self, limit: int = 12) -> list[dict[str, Any]]:
        query = """
            SELECT
                a.id, a.game_id, a.name, a.description, a.icon_url, a.is_missable,
                g.title AS game_title, g.platform_label, g.dominant_color, g.cover_local_path
            FROM achievements a
            JOIN games g ON g.id = a.game_id
            WHERE a.is_focused = 1 AND a.unlocked = 0
            ORDER BY a.is_missable DESC, g.updated_at DESC
            LIMIT ?
        """
        with self._connect() as conn:
            rows = conn.execute(query, (limit,)).fetchall()
            items: list[dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                local_p = d.pop("cover_local_path", "")
                d["cover_api_url"] = (
                    f"/covers/{Path(local_p).name}"
                    if local_p and Path(local_p).exists()
                    else ""
                )
                d["is_missable"] = bool(d["is_missable"])
                d["dominant_color"] = d["dominant_color"] or "#6366f1"
                items.append(d)
            return items

    def toggle_achievement_flag(
        self, achievement_id: int, field_name: str, value: bool
    ) -> Optional[AchievementRecord]:
        if field_name not in {"is_missable", "is_focused", "unlocked"}:
            raise ValueError(f"Campo inválido: {field_name}")

        with self._connect() as conn:
            if field_name == "unlocked":
                unlock_time = (
                    datetime.now().strftime("%Y-%m-%d %H:%M") if value else None
                )
                conn.execute(
                    "UPDATE achievements SET unlocked = ?, unlock_time = ? WHERE id = ?",
                    (1 if value else 0, unlock_time, achievement_id),
                )
            else:
                conn.execute(
                    f"UPDATE achievements SET {field_name} = ? WHERE id = ?",
                    (1 if value else 0, achievement_id),
                )
            row = conn.execute(
                "SELECT * FROM achievements WHERE id = ?", (achievement_id,)
            ).fetchone()
            return self._row_to_achievement(row) if row else None

    def add_manual_achievement(
        self,
        game_id: int,
        name: str,
        description: str = "",
        unlocked: bool = False,
        is_missable: bool = False,
    ) -> AchievementRecord:
        external_id = f"manual_ach_{datetime.now().strftime('%Y%m%d%H%M%S%f')}"
        unlock_time = datetime.now().strftime("%Y-%m-%d %H:%M") if unlocked else None
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO achievements (
                    game_id, external_id, name, description, unlocked, unlock_time, is_missable
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    game_id,
                    external_id,
                    name.strip(),
                    description.strip(),
                    1 if unlocked else 0,
                    unlock_time,
                    1 if is_missable else 0,
                ),
            )
            row = conn.execute(
                "SELECT * FROM achievements WHERE id = ?", (int(cur.lastrowid),)
            ).fetchone()
            return self._row_to_achievement(row)

    def _row_to_achievement(self, row: sqlite3.Row) -> AchievementRecord:
        return AchievementRecord(
            id=int(row["id"]),
            game_id=int(row["game_id"]),
            external_id=row["external_id"],
            name=row["name"],
            description=row["description"] or "",
            icon_url=row["icon_url"] or "",
            unlocked=bool(row["unlocked"]),
            unlock_time=row["unlock_time"],
            is_missable=bool(row["is_missable"]),
            is_focused=bool(row["is_focused"]),
            rarity_pct=(
                float(row["rarity_pct"]) if row["rarity_pct"] is not None else None
            ),
        )

    # ------------------------------------------------------------------
    # Estatísticas & Resumo do Launcher
    # ------------------------------------------------------------------

    def get_dashboard_stats(self) -> dict[str, Any]:
        games = [g for g in self.list_games() if not g.is_app]
        total_games = len(games)
        total_minutes = sum(g.playtime_minutes for g in games)
        total_hours = round(total_minutes / 60.0, 1)
        platinum_games = [g for g in games if g.is_platinum]
        installed_games = [g for g in games if g.is_installed]
        playing_games = [
            g for g in games if g.play_status == "playing" and not g.is_platinum
        ]
        completed_games = [g for g in games if g.play_status == "completed" or g.is_platinum]

        total_ach = sum(g.total_achievements for g in games)
        unlocked_ach = sum(g.unlocked_achievements for g in games)
        games_with_progress = [g for g in games if g.total_achievements > 0 or g.manual_progress_pct is not None]
        avg_completion = (
            round(
                sum(g.progress_pct for g in games_with_progress)
                / len(games_with_progress),
                1,
            )
            if games_with_progress
            else 0.0
        )

        by_platform: dict[str, dict[str, Any]] = {}
        for g in games:
            plat = g.platform_label or "Outro"
            if plat not in by_platform:
                by_platform[plat] = {"count": 0, "hours": 0.0, "platinums": 0}
            by_platform[plat]["count"] += 1
            by_platform[plat]["hours"] = round(
                by_platform[plat]["hours"] + g.playtime_hours, 1
            )
            if g.is_platinum:
                by_platform[plat]["platinums"] += 1

        recent_games = sorted(
            games,
            key=lambda x: (x.last_played_at or "", x.playtime_minutes),
            reverse=True,
        )[:10]

        return {
            "total_games": total_games,
            "installed_count": len(installed_games),
            "total_hours": total_hours,
            "platinum_count": len(platinum_games),
            "playing_count": len(playing_games),
            "completed_count": len(completed_games),
            "total_achievements": total_ach,
            "unlocked_achievements": unlocked_ach,
            "avg_completion_pct": avg_completion,
            "by_platform": by_platform,
            "recent_games": [g.to_dict() for g in recent_games],
            "playing_games": [g.to_dict() for g in (playing_games or recent_games[:6])],
            "platinum_games": [g.to_dict() for g in platinum_games[:12]],
            "focused_achievements": self.list_focused_achievements(limit=12),
        }

    # ------------------------------------------------------------------
    # Backups Locais
    # ------------------------------------------------------------------

    def create_backup(self, tag: str = "manual") -> Path:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_db_path = BACKUPS_DIR / f"trophyhub_{tag}_{stamp}.db"

        with self._connect() as src_conn:
            dst_conn = sqlite3.connect(backup_db_path)
            try:
                src_conn.backup(dst_conn)
            finally:
                dst_conn.close()

        export_json_path = BACKUPS_DIR / f"trophyhub_{tag}_{stamp}.json"
        games = self.list_games()
        payload = {
            "exported_at": datetime.now().isoformat(timespec="seconds"),
            "games_count": len(games),
            "games": [
                {
                    "title": g.title,
                    "source": g.source,
                    "external_id": g.external_id,
                    "platform_label": g.platform_label,
                    "play_status": g.play_status,
                    "playtime_minutes": g.playtime_minutes,
                    "progress_pct": g.progress_pct,
                    "personal_notes": g.personal_notes,
                    "guide_links": g.guide_links,
                }
                for g in games
            ],
        }
        export_json_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        return backup_db_path

    def restore_backup(self, backup_file: Path) -> None:
        backup_file = Path(backup_file)
        if not backup_file.exists():
            raise FileNotFoundError(f"Backup não encontrado: {backup_file}")
        if self.db_path.exists():
            self.create_backup(tag="pre_restore")
        src_conn = sqlite3.connect(backup_file)
        try:
            with self._connect() as dst_conn:
                src_conn.backup(dst_conn)
        finally:
            src_conn.close()

    def list_backups(self) -> list[Path]:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        return sorted(BACKUPS_DIR.glob("trophyhub_*.db"), reverse=True)

    # ------------------------------------------------------------------
    # Lista de Desejos (Wishlist Local + Sincronização Steam)
    # ------------------------------------------------------------------

    def list_wishlist(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM wishlist ORDER BY discount_pct DESC, added_at DESC"
            ).fetchall()
            return [
                {
                    "appid": int(r["appid"]),
                    "title": r["title"],
                    "header_url": r["header_url"] or "",
                    "poster_url": r["poster_url"] or "",
                    "dominant_color": r["dominant_color"] or "#6366f1",
                    "final_price": r["final_price"] or "",
                    "original_price": r["original_price"] or "",
                    "discount_pct": int(r["discount_pct"] or 0),
                    "is_historical_low": bool(r["is_historical_low"]),
                    "synced_to_steam": bool(r["synced_to_steam"]),
                    "added_at": r["added_at"],
                }
                for r in rows
            ]

    def get_wishlist_appids(self) -> set[int]:
        with self._connect() as conn:
            rows = conn.execute("SELECT appid FROM wishlist").fetchall()
            return {int(r["appid"]) for r in rows}

    def upsert_wishlist_item(
        self,
        appid: int,
        title: str,
        header_url: str = "",
        poster_url: str = "",
        dominant_color: str = "",
        final_price: str = "",
        original_price: str = "",
        discount_pct: int = 0,
        is_historical_low: bool = False,
        synced_to_steam: bool = False,
    ) -> dict[str, Any]:
        now = datetime.now().isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO wishlist (
                    appid, title, header_url, poster_url, dominant_color,
                    final_price, original_price, discount_pct,
                    is_historical_low, synced_to_steam, added_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(appid) DO UPDATE SET
                    title = CASE WHEN excluded.title != '' THEN excluded.title ELSE wishlist.title END,
                    header_url = CASE WHEN excluded.header_url != '' THEN excluded.header_url ELSE wishlist.header_url END,
                    poster_url = CASE WHEN excluded.poster_url != '' THEN excluded.poster_url ELSE wishlist.poster_url END,
                    dominant_color = CASE WHEN excluded.dominant_color != '' THEN excluded.dominant_color ELSE wishlist.dominant_color END,
                    final_price = CASE WHEN excluded.final_price != '' THEN excluded.final_price ELSE wishlist.final_price END,
                    original_price = CASE WHEN excluded.original_price != '' THEN excluded.original_price ELSE wishlist.original_price END,
                    discount_pct = excluded.discount_pct,
                    is_historical_low = excluded.is_historical_low,
                    synced_to_steam = CASE
                        WHEN excluded.synced_to_steam = 1 THEN 1
                        ELSE wishlist.synced_to_steam
                    END
                """,
                (
                    int(appid),
                    title.strip() or f"Steam App {appid}",
                    header_url,
                    poster_url,
                    dominant_color,
                    final_price,
                    original_price,
                    int(discount_pct or 0),
                    1 if is_historical_low else 0,
                    1 if synced_to_steam else 0,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM wishlist WHERE appid = ?", (int(appid),)
            ).fetchone()
            return {
                "appid": int(row["appid"]),
                "title": row["title"],
                "header_url": row["header_url"] or "",
                "poster_url": row["poster_url"] or "",
                "dominant_color": row["dominant_color"] or "#6366f1",
                "final_price": row["final_price"] or "",
                "original_price": row["original_price"] or "",
                "discount_pct": int(row["discount_pct"] or 0),
                "is_historical_low": bool(row["is_historical_low"]),
                "synced_to_steam": bool(row["synced_to_steam"]),
                "added_at": row["added_at"],
            }

    def remove_from_wishlist(self, appid: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM wishlist WHERE appid = ?", (int(appid),))

    def find_game_by_steam_appid(self, appid: int) -> Optional[int]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id FROM games WHERE source = 'steam' AND external_id = ?",
                (str(appid),),
            ).fetchone()
            return int(row["id"]) if row else None

    # ------------------------------------------------------------------
    # Telemetria de Sessões (Logs de Desempenho por Jogo)
    # ------------------------------------------------------------------

    def save_telemetry_session(self, payload: dict[str, Any]) -> int:
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO telemetry_sessions (
                    game_id, started_at, ended_at, duration_seconds,
                    avg_fps, low_1_pct, avg_frametime_ms,
                    avg_gpu_usage, max_gpu_temp, avg_cpu_usage,
                    peak_vram_mb, peak_ram_mb, preset_applied, samples_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(payload["game_id"]),
                    payload["started_at"],
                    payload["ended_at"],
                    int(payload.get("duration_seconds") or 0),
                    payload.get("avg_fps"),
                    payload.get("low_1_pct"),
                    payload.get("avg_frametime_ms"),
                    payload.get("avg_gpu_usage"),
                    payload.get("max_gpu_temp"),
                    payload.get("avg_cpu_usage"),
                    payload.get("peak_vram_mb"),
                    payload.get("peak_ram_mb"),
                    payload.get("preset_applied") or "",
                    json.dumps(payload.get("samples") or []),
                ),
            )
            return int(cur.lastrowid)

    def list_telemetry_sessions(
        self, game_id: int, limit: int = 12
    ) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM telemetry_sessions
                WHERE game_id = ?
                ORDER BY id DESC
                LIMIT ?
                """,
                (game_id, limit),
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                try:
                    samples = json.loads(r["samples_json"] or "[]")
                except Exception:
                    samples = []
                out.append(
                    {
                        "id": int(r["id"]),
                        "game_id": int(r["game_id"]),
                        "started_at": r["started_at"],
                        "ended_at": r["ended_at"],
                        "duration_seconds": int(r["duration_seconds"] or 0),
                        "avg_fps": r["avg_fps"],
                        "low_1_pct": r["low_1_pct"],
                        "avg_frametime_ms": r["avg_frametime_ms"],
                        "avg_gpu_usage": r["avg_gpu_usage"],
                        "max_gpu_temp": r["max_gpu_temp"],
                        "avg_cpu_usage": r["avg_cpu_usage"],
                        "peak_vram_mb": r["peak_vram_mb"],
                        "peak_ram_mb": r["peak_ram_mb"],
                        "preset_applied": r["preset_applied"] or "",
                        "samples": samples,
                    }
                )
            return out

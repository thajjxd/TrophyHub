"""
Conector de Adição Manual (Consoles / Outros Launchers).
Gera capa minimalista e extrai cor dominante automaticamente caso o usuário não envie imagem.
"""

from datetime import datetime
from typing import Optional
import uuid

from connectors.base import BaseConnector, ProgressCallback
from core.cover_manager import CoverManager
from core.database import Database
from core.models import VALID_PLAY_STATUSES, AchievementDTO, GameDTO


SUPPORTED_MANUAL_PLATFORMS = [
    "PS5",
    "PS4",
    "Xbox Series X|S",
    "Xbox One",
    "Nintendo Switch",
    "Retro / Emulador",
    "PC (Epic / GOG / Game Pass)",
    "Outro",
]


class ManualConnector(BaseConnector):
    """Gerencia a criação e leitura de jogos cadastrados manualmente no SQLite."""

    def __init__(self, db: Database, cover_manager: CoverManager) -> None:
        self.db = db
        self.cover_manager = cover_manager

    @property
    def source_id(self) -> str:
        return "manual"

    @property
    def display_name(self) -> str:
        return "Cadastro Manual (Consoles / Outros)"

    @property
    def requires_credentials(self) -> bool:
        return False

    def is_configured(self) -> bool:
        return True

    def validate_credentials(self) -> tuple[bool, str]:
        return True, "Conector manual ativo 100% offline."

    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        games = [g for g in self.db.list_games() if g.source == self.source_id]
        if on_progress:
            on_progress(f"{len(games)} jogos manuais carregados.", 1.0)
        return [
            GameDTO(
                external_id=g.external_id,
                source=g.source,
                platform_label=g.platform_label,
                title=g.title,
                playtime_minutes=g.playtime_minutes,
                cover_local_path=g.cover_local_path,
                dominant_color=g.dominant_color,
                play_status=g.play_status,
                launch_target=g.launch_target,
                last_played_at=g.last_played_at,
                manual_progress_pct=g.manual_progress_pct,
                personal_notes=g.personal_notes,
                guide_links=g.guide_links,
            )
            for g in games
        ]

    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        for g in self.db.list_games():
            if g.source == self.source_id and g.external_id == external_game_id:
                return [
                    AchievementDTO(
                        external_id=a.external_id,
                        name=a.name,
                        description=a.description,
                        unlocked=a.unlocked,
                        unlock_time=a.unlock_time,
                        is_missable=a.is_missable,
                        is_focused=a.is_focused,
                    )
                    for a in self.db.list_achievements(g.id)
                ]
        return []

    def create_manual_game(
        self,
        title: str,
        platform_label: str,
        playtime_hours: float = 0.0,
        play_status: str = "playing",
        manual_progress_pct: Optional[float] = None,
        raw_achievements_lines: str = "",
        local_cover_file: str = "",
        uploaded_cover_bytes: Optional[bytes] = None,
        personal_notes: str = "",
        guide_links: str = "",
        launch_target: str = "",
    ) -> int:
        ext_id = f"manual_{uuid.uuid4().hex[:12]}"
        playtime_minutes = max(0, int(round(playtime_hours * 60)))
        now_iso = datetime.now().isoformat(timespec="seconds")
        clean_platform = platform_label.strip() or "PS5"

        saved_cover = ""
        dominant_color = ""
        if uploaded_cover_bytes:
            saved_cover, dominant_color = self.cover_manager.import_uploaded_bytes(
                uploaded_cover_bytes, ext_id
            )
        elif local_cover_file.strip():
            saved_cover, dominant_color = self.cover_manager.import_local_cover(
                local_cover_file.strip(), ext_id
            )

        if not saved_cover:
            saved_cover, dominant_color = self.cover_manager.ensure_procedural_cover(
                ext_id, title.strip(), clean_platform
            )

        parsed_achievements = self.parse_manual_achievements(raw_achievements_lines)
        effective_pct = None if parsed_achievements else manual_progress_pct

        status = play_status if play_status in VALID_PLAY_STATUSES else "playing"
        if effective_pct is not None and effective_pct >= 100.0:
            status = "platinum"

        dto = GameDTO(
            external_id=ext_id,
            source=self.source_id,
            platform_label=clean_platform,
            title=title.strip(),
            playtime_minutes=playtime_minutes,
            cover_local_path=saved_cover,
            dominant_color=dominant_color,
            play_status=status,
            is_installed=bool(launch_target.strip()),
            launch_target=launch_target.strip(),
            last_played_at=now_iso,
            manual_progress_pct=effective_pct,
            personal_notes=personal_notes.strip(),
            guide_links=guide_links.strip(),
            is_mock=False,
            achievements_synced=True,
            achievements=parsed_achievements,
        )
        return self.db.upsert_game(dto)

    @staticmethod
    def parse_manual_achievements(raw_text: str) -> list[AchievementDTO]:
        achievements: list[AchievementDTO] = []
        if not raw_text or not raw_text.strip():
            return achievements

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        for idx, raw_line in enumerate(raw_text.splitlines(), start=1):
            line = raw_line.strip()
            if not line:
                continue

            unlocked = False
            lower = line.lower()
            if lower.startswith("[x]"):
                unlocked = True
                line = line[3:].strip()
            elif lower.startswith("[ ]") or lower.startswith("[]"):
                line = line.split("]", 1)[1].strip()
            elif line.startswith("* ") or line.startswith("- "):
                line = line[2:].strip()

            if "|" in line:
                name_part, desc_part = line.split("|", 1)
                name = name_part.strip()
                desc = desc_part.strip()
            else:
                name = line.strip()
                desc = ""

            if not name:
                continue

            achievements.append(
                AchievementDTO(
                    external_id=f"m_ach_{idx:03d}_{uuid.uuid4().hex[:6]}",
                    name=name,
                    description=desc,
                    unlocked=unlocked,
                    unlock_time=now_str if unlocked else None,
                )
            )
        return achievements

"""
Modelos de dados (DTOs e entidades) compartilhados entre conectores, banco SQLite e API FastAPI.
"""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional


VALID_PLAY_STATUSES = {"playing", "backlog", "completed", "platinum", "dropped"}

# Aplicativos / utilitários da Steam (não são jogos e ficam em seção separada "Apps & Utilitários")
UTILITY_STEAM_APPIDS = {
    "228980",   # Steamworks Common Redistributables
    "250820",   # SteamVR
    "223850",   # 3DMark
    "365670",   # Blender
    "388080",   # Borderless Gaming
    "404790",   # Godot Engine
    "431730",   # Aseprite
    "431960",   # Wallpaper Engine
    "496100",   # VRMark
    "629520",   # Soundpad
    "964460",   # Desktop+
    "993090",   # Lossless Scaling
    "1009850",  # OVR Toolkit
    "1068820",  # XSOverlay
    "1366800",  # Crosshair X
    "1477830",  # Wallpaper Alive
    "1905180",  # OBS Studio
    "3613770",  # ShaderGlass
}

UTILITY_TITLE_KEYWORDS = (
    "wallpaper engine",
    "soundpad",
    "shaderglass",
    "lossless scaling",
    "borderless gaming",
    "godot engine",
    "crosshair x",
    "3dmark",
    "vrmark",
    "obs studio",
    "aseprite",
    "blender",
    "dedicated server",
    "soundtrack",
    "artbook",
)


def is_utility_app(source: str, external_id: str, title: str) -> bool:
    """Identifica se o item é um aplicativo/utilitário (ex.: Wallpaper Engine, Soundpad, ShaderGlass)."""
    if source == "steam" and str(external_id).strip() in UTILITY_STEAM_APPIDS:
        return True
    low = (title or "").strip().lower()
    return any(kw in low for kw in UTILITY_TITLE_KEYWORDS)


@dataclass
class AchievementDTO:
    """Representação padronizada de uma conquista/troféu vinda de qualquer conector."""
    external_id: str
    name: str
    description: str = ""
    unlocked: bool = False
    unlock_time: Optional[str] = None
    icon_url: str = ""
    rarity_pct: Optional[float] = None
    is_missable: bool = False
    is_focused: bool = False


@dataclass
class GameDTO:
    """Representação padronizada de um jogo vindo de qualquer conector."""
    external_id: str
    source: str  # Ex: 'steam', 'manual', 'retroachievements', 'psn', 'xbox'
    platform_label: str  # Ex: 'Steam', 'PS5', 'Xbox Series X|S', 'Nintendo Switch'
    title: str
    playtime_minutes: int = 0
    cover_url: str = ""
    cover_local_path: str = ""
    hero_url: str = ""
    logo_url: str = ""
    platform_title_id: str = ""
    dominant_color: str = ""
    play_status: str = "backlog"
    is_installed: bool = False
    is_favorite: bool = False
    launch_target: str = ""
    last_played_at: Optional[str] = None
    manual_progress_pct: Optional[float] = None
    personal_notes: str = ""
    guide_links: str = ""
    is_mock: bool = False
    achievements_synced: bool = False
    achievements: list[AchievementDTO] = field(default_factory=list)


@dataclass
class AchievementRecord:
    """Entidade persistida de conquista no banco SQLite."""
    id: int
    game_id: int
    external_id: str
    name: str
    description: str
    icon_url: str
    unlocked: bool
    unlock_time: Optional[str]
    is_missable: bool
    is_focused: bool
    rarity_pct: Optional[float]

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "game_id": self.game_id,
            "external_id": self.external_id,
            "name": self.name,
            "description": self.description,
            "icon_url": self.icon_url,
            "unlocked": self.unlocked,
            "unlock_time": self.unlock_time,
            "is_missable": self.is_missable,
            "is_focused": self.is_focused,
            "rarity_pct": self.rarity_pct,
        }


@dataclass
class GameRecord:
    """Entidade persistida de jogo com métricas agregadas de conquistas e metadados de launcher."""
    id: int
    external_id: str
    source: str
    platform_label: str
    title: str
    playtime_minutes: int
    cover_url: str
    cover_local_path: str
    dominant_color: str
    play_status: str
    is_installed: bool
    is_favorite: bool
    launch_target: str
    last_played_at: Optional[str]
    manual_progress_pct: Optional[float]
    personal_notes: str
    guide_links: str
    is_mock: bool
    hero_url: str = ""
    logo_url: str = ""
    platform_title_id: str = ""
    achievements_synced: bool = False
    total_achievements: int = 0
    unlocked_achievements: int = 0

    @property
    def is_app(self) -> bool:
        """Retorna True se o item for um aplicativo/utilitário (separado dos jogos)."""
        return is_utility_app(self.source, self.external_id, self.title)

    @property
    def playtime_hours(self) -> float:
        """Retorna o tempo jogado convertido em horas com uma casa decimal."""
        return round(self.playtime_minutes / 60.0, 1)

    @property
    def progress_pct(self) -> float:
        """Calcula a porcentagem de conclusão (0 a 100)."""
        if self.total_achievements > 0:
            return round((self.unlocked_achievements / self.total_achievements) * 100.0, 1)
        if self.manual_progress_pct is not None:
            return round(max(0.0, min(100.0, float(self.manual_progress_pct))), 1)
        return 0.0

    @property
    def is_platinum(self) -> bool:
        """Indica se o jogo atingiu 100% das conquistas/troféus ou foi marcado como platinado."""
        if self.play_status == "platinum":
            return True
        if self.total_achievements > 0:
            return self.unlocked_achievements >= self.total_achievements
        if self.manual_progress_pct is not None:
            return self.manual_progress_pct >= 100.0
        return False

    @property
    def status_category(self) -> str:
        """Retorna 'platinado', 'em_andamento' ou 'nao_iniciado'."""
        if self.is_platinum:
            return "platinado"
        if self.progress_pct > 0 or self.playtime_minutes > 0 or self.play_status in {"playing", "completed"}:
            return "em_andamento"
        return "nao_iniciado"

    @property
    def cover_api_url(self) -> str:
        """Retorna a URL relativa servida pelo FastAPI para a capa em cache local."""
        if self.cover_local_path:
            p = Path(self.cover_local_path)
            if p.exists():
                return f"/covers/{p.name}"
        return ""

    @property
    def effective_launch_uri(self) -> str:
        if self.launch_target:
            return self.launch_target
        if self.source == "steam" and self.external_id.isdigit():
            return f"steam://rungameid/{self.external_id}"
        return ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "external_id": self.external_id,
            "source": self.source,
            "platform_label": self.platform_label,
            "title": self.title,
            "playtime_minutes": self.playtime_minutes,
            "playtime_hours": self.playtime_hours,
            "cover_url": self.cover_url,
            "cover_api_url": self.cover_api_url,
            "hero_url": self.hero_url,
            "logo_url": self.logo_url,
            "dominant_color": self.dominant_color or "#6366f1",
            "play_status": "platinum" if self.is_platinum else (self.play_status or "backlog"),
            "is_installed": self.is_installed,
            "is_favorite": self.is_favorite,
            "launch_uri": self.effective_launch_uri,
            "last_played_at": self.last_played_at,
            "manual_progress_pct": self.manual_progress_pct,
            "personal_notes": self.personal_notes,
            "guide_links": self.guide_links,
            "is_mock": self.is_mock,
            "achievements_synced": self.achievements_synced,
            "total_achievements": self.total_achievements,
            "unlocked_achievements": self.unlocked_achievements,
            "progress_pct": self.progress_pct,
            "is_platinum": self.is_platinum,
            "is_app": self.is_app,
            "status_category": self.status_category,
        }

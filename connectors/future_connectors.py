"""
Pontos de extensão preparados para as próximas fases do TrophyHub:
- RetroAchievements (Web API oficial via username + Web API Key)
- PlayStation Network (PSN)
- Xbox Live (OpenXBL / Xbox API)

Como todos herdam de `BaseConnector` e retornam `GameDTO` / `AchievementDTO`,
basta implementar os métodos HTTP abaixo e ativar `is_available = True` para
que apareçam automaticamente no SyncService e na Biblioteca sem reescrever a UI.
"""

from typing import Optional

from connectors.base import BaseConnector, ConnectorError, ProgressCallback
from core.models import AchievementDTO, GameDTO


class RetroAchievementsConnector(BaseConnector):
    """Stub preparado para integração futura com RetroAchievements.org."""

    @property
    def source_id(self) -> str:
        return "retroachievements"

    @property
    def display_name(self) -> str:
        return "RetroAchievements"

    @property
    def is_available(self) -> bool:
        return False

    def is_configured(self) -> bool:
        return False

    def validate_credentials(self) -> tuple[bool, str]:
        return False, "Conector RetroAchievements previsto para a Fase 2."

    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        raise ConnectorError("Conector RetroAchievements ainda não habilitado.")

    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        return []


class XboxConnector(BaseConnector):
    """Stub preparado para integração futura com Xbox Network / OpenXBL."""

    @property
    def source_id(self) -> str:
        return "xbox"

    @property
    def display_name(self) -> str:
        return "Xbox Network"

    @property
    def is_available(self) -> bool:
        return False

    def is_configured(self) -> bool:
        return False

    def validate_credentials(self) -> tuple[bool, str]:
        return False, "Conector Xbox previsto para a Fase 2 (use Cadastro Manual por enquanto)."

    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        raise ConnectorError("Conector Xbox ainda não habilitado.")

    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        return []

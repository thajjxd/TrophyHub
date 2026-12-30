"""
Registro central de conectores do TrophyHub.
"""

from connectors.base import BaseConnector, ConnectorError, ProgressCallback
from connectors.future_connectors import (
    RetroAchievementsConnector,
    XboxConnector,
)
from connectors.manual_connector import SUPPORTED_MANUAL_PLATFORMS, ManualConnector
from connectors.psn_connector import PSNConnector
from connectors.steam_connector import SteamConnector
from connectors.steam_local import (
    detect_installed_steam_games,
    detect_local_steam_accounts,
    find_local_steam_cover,
    get_steam_install_path,
)

__all__ = [
    "BaseConnector",
    "ConnectorError",
    "ProgressCallback",
    "SteamConnector",
    "ManualConnector",
    "SUPPORTED_MANUAL_PLATFORMS",
    "RetroAchievementsConnector",
    "PSNConnector",
    "XboxConnector",
    "detect_installed_steam_games",
    "detect_local_steam_accounts",
    "find_local_steam_cover",
    "get_steam_install_path",
]

"""
Contrato base (Interface / Classe Abstrata) para todos os conectores de plataforma.
Qualquer nova plataforma (RetroAchievements, PSN, Xbox, GOG, Epic) deve herdar de
BaseConnector, permitindo sincronizar bibliotecas sem reescrever a interface gráfica.
"""

from abc import ABC, abstractmethod
from typing import Callable, Optional

from core.models import AchievementDTO, GameDTO


ProgressCallback = Callable[[str, float], None]


class ConnectorError(Exception):
    """Exceção amigável lançada por conectores em falhas de rede ou credenciais."""


class BaseConnector(ABC):
    """Interface padrão que todo conector de plataforma do TrophyHub deve implementar."""

    @property
    @abstractmethod
    def source_id(self) -> str:
        """Identificador interno único da fonte (ex: 'steam', 'manual', 'psn', 'xbox', 'ra')."""

    @property
    @abstractmethod
    def display_name(self) -> str:
        """Nome amigável exibido na interface (ex: 'Steam', 'Cadastro Manual', 'PlayStation Network')."""

    @property
    def is_available(self) -> bool:
        """Indica se o conector já está ativo nesta fase do projeto."""
        return True

    @property
    def requires_credentials(self) -> bool:
        """Indica se o conector exige chaves/tokens na tela de Configurações."""
        return True

    @abstractmethod
    def is_configured(self) -> bool:
        """Retorna True se as credenciais mínimas necessárias já foram preenchidas."""

    @abstractmethod
    def validate_credentials(self) -> tuple[bool, str]:
        """
        Valida a conexão e credenciais com a plataforma remota.
        Retorna (sucesso: bool, mensagem_de_status: str).
        """

    @abstractmethod
    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        """
        Busca a biblioteca completa do usuário na plataforma, já convertida para GameDTO.
        Pode usar `on_progress(mensagem, progresso_0_a_1)` para atualizar a UI em tempo real.
        """

    @abstractmethod
    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        """Busca a lista detalhada de conquistas/troféus de um jogo específico."""

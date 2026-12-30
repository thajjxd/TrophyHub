"""
Dados de demonstração (Mock Data) carregados automaticamente quando o usuário
abre o TrophyHub pela primeira vez sem ter configurado uma Steam API Key.
Permite testar imediatamente o Dashboard, Grid, Filtros e Detalhes de Platina.
"""

from core.database import Database
from core.models import AchievementDTO, GameDTO


def build_mock_games() -> list[GameDTO]:
    """Cria uma coleção realista de jogos Steam e Consoles (Manuais)."""
    return [
        GameDTO(
            external_id="1245620",
            source="steam",
            platform_label="Steam",
            title="ELDEN RING",
            playtime_minutes=7950,  # 132.5h
            last_played_at="2026-12-26T22:15:00",
            personal_notes=(
                "Platina concluída! Fiz backup do save antes de escolher o final da Ranni "
                "e do Lorde da Chama Frenética."
            ),
            guide_links=(
                "https://psnprofiles.com/guides/14002-elden-ring\n"
                "https://eldenring.wiki.fextralife.com/Trophy+and+Achievement+Guide"
            ),
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="ACH_ER_01",
                    name="Anel Prístino",
                    description="Obteve todas as conquistas.",
                    unlocked=True,
                    unlock_time="2026-12-26 22:10",
                ),
                AchievementDTO(
                    external_id="ACH_ER_02",
                    name="Era das Estrelas",
                    description="Alcançou o final 'Era das Estrelas'.",
                    unlocked=True,
                    unlock_time="2026-12-20 19:40",
                ),
                AchievementDTO(
                    external_id="ACH_ER_03",
                    name="Portador de Estilhaços Malenia",
                    description="Derrotou Malenia, a Espada de Miquella.",
                    unlocked=True,
                    unlock_time="2026-12-18 23:55",
                ),
                AchievementDTO(
                    external_id="ACH_ER_04",
                    name="Armamentos Lendários",
                    description="Adquiriu todos os armamentos lendários (atenção ao Raio de Gransax antes de queimar a Térvore!).",
                    unlocked=True,
                    unlock_time="2026-12-15 17:12",
                    is_missable=True,
                ),
                AchievementDTO(
                    external_id="ACH_ER_05",
                    name="Feitiços e Encantamentos Lendários",
                    description="Adquiriu todos os feitiços e encantamentos lendários.",
                    unlocked=True,
                    unlock_time="2026-12-22 21:03",
                ),
                AchievementDTO(
                    external_id="ACH_ER_06",
                    name="Cinzas Lendárias",
                    description="Adquiriu todas as cinzas de espírito lendárias.",
                    unlocked=True,
                    unlock_time="2026-12-24 16:30",
                ),
            ],
        ),
        GameDTO(
            external_id="1091500",
            source="steam",
            platform_label="Steam",
            title="Cyberpunk 2077",
            playtime_minutes=5190,  # 86.5h
            last_played_at="2026-12-27T01:20:00",
            personal_notes=(
                "Faltam apenas 2 conquistas para o 100%! Lembrar de salvar Takemura na "
                "missão Search and Destroy para não perder o troféu O Diabo."
            ),
            guide_links="https://www.powerpyx.com/cyberpunk-2077-trophy-guide-roadmap/",
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="ACH_CP_01",
                    name="O Louco",
                    description="Torne-se um mercenário.",
                    unlocked=True,
                    unlock_time="2026-11-10 14:20",
                ),
                AchievementDTO(
                    external_id="ACH_CP_02",
                    name="Lenda da Afterlife",
                    description="Alcance o nível máximo de Credibilidade.",
                    unlocked=True,
                    unlock_time="2026-12-01 20:45",
                ),
                AchievementDTO(
                    external_id="ACH_CP_03",
                    name="Cidade das Luzes",
                    description="Conclua todos os serviços e ocorrências policiais em Watson.",
                    unlocked=True,
                    unlock_time="2026-12-12 18:10",
                ),
                AchievementDTO(
                    external_id="ACH_CP_04",
                    name="V de Vingança",
                    description="Após se reviver com Segundo Fôlego, mate ou incapacite o inimigo em até 5 segundos.",
                    unlocked=True,
                    unlock_time="2026-12-19 22:05",
                ),
                AchievementDTO(
                    external_id="ACH_CP_05",
                    name="O Diabo",
                    description="Ajude Takemura a vingar a morte de Saburo Arasaka.",
                    unlocked=False,
                    is_missable=True,
                    is_focused=True,
                ),
                AchievementDTO(
                    external_id="ACH_CP_06",
                    name="Autojock",
                    description="Compre todos os veículos disponíveis para venda em Night City.",
                    unlocked=False,
                    is_focused=True,
                ),
            ],
        ),
        GameDTO(
            external_id="367520",
            source="steam",
            platform_label="Steam",
            title="Hollow Knight",
            playtime_minutes=3480,  # 58.0h
            last_played_at="2026-12-21T20:00:00",
            personal_notes="Treinando o Panteão de Hallownest no Salão dos Deuses antes da tentativa real.",
            guide_links="https://steamcommunity.com/sharedfiles/filedetails/?id=936948247",
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="ACH_HK_01",
                    name="Falsidade",
                    description="Derrote o Falso Cavaleiro.",
                    unlocked=True,
                    unlock_time="2026-10-03 19:00",
                ),
                AchievementDTO(
                    external_id="ACH_HK_02",
                    name="Conclusão Pura",
                    description="Alcance 112% de conclusão e termine o jogo.",
                    unlocked=True,
                    unlock_time="2026-12-14 23:15",
                ),
                AchievementDTO(
                    external_id="ACH_HK_03",
                    name="Abrace o Vazio",
                    description="Ascenda no Panteão de Hallownest e tome seu lugar no topo.",
                    unlocked=False,
                    is_focused=True,
                ),
                AchievementDTO(
                    external_id="ACH_HK_04",
                    name="Alma de Aço",
                    description="Finalize o jogo no modo Alma de Aço (sem morrer).",
                    unlocked=False,
                    is_missable=True,
                ),
                AchievementDTO(
                    external_id="ACH_HK_05",
                    name="Speedrun 2",
                    description="Complete o jogo em menos de 5 horas.",
                    unlocked=False,
                ),
            ],
        ),
        GameDTO(
            external_id="manual_ps5_astrobot",
            source="manual",
            platform_label="PS5",
            title="Astro Bot",
            playtime_minutes=1140,  # 19.0h
            last_played_at="2026-12-24T18:30:00",
            personal_notes="Platina super divertida no PS5! Todos os 301 Bots resgatados.",
            guide_links="https://psnprofiles.com/guides/20437-astro-bot",
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="M_AB_01",
                    name="Astro-nômico!",
                    description="Conquistou todos os troféus de Astro Bot.",
                    unlocked=True,
                    unlock_time="2026-12-24 18:28",
                ),
                AchievementDTO(
                    external_id="M_AB_02",
                    name="Desafio do Mestre Dourado",
                    description="Concluiu a fase final da Estátua Dourada.",
                    unlocked=True,
                    unlock_time="2026-12-24 18:25",
                ),
                AchievementDTO(
                    external_id="M_AB_03",
                    name="Resgate Total",
                    description="Resgatou todos os 300 Bots nas galáxias.",
                    unlocked=True,
                    unlock_time="2026-12-23 21:40",
                ),
                AchievementDTO(
                    external_id="M_AB_04",
                    name="Caçador de Quebra-Cabeças",
                    description="Coletou todas as peças de quebra-cabeça.",
                    unlocked=True,
                    unlock_time="2026-12-22 20:10",
                ),
            ],
        ),
        GameDTO(
            external_id="manual_ps5_ff7rebirth",
            source="manual",
            platform_label="PS5",
            title="Final Fantasy VII Rebirth",
            playtime_minutes=5640,  # 94.0h
            last_played_at="2026-12-25T23:00:00",
            personal_notes="Falta terminar os simuladores Brutal/Lendário do Chadley e os capítulos no Hard Mode.",
            guide_links="https://psnprofiles.com/guides/18935-final-fantasy-vii-rebirth",
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="M_FF7_01",
                    name="O Planeta Agradece",
                    description="Concluiu a campanha principal pela primeira vez.",
                    unlocked=True,
                    unlock_time="2026-11-28 23:42",
                ),
                AchievementDTO(
                    external_id="M_FF7_02",
                    name="Mestre do Sangue da Rainha",
                    description="Venceu todos os duelistas de Queen's Blood.",
                    unlocked=True,
                    unlock_time="2026-12-08 19:15",
                ),
                AchievementDTO(
                    external_id="M_FF7_03",
                    name="Colecionador 7 Estrelas",
                    description="Obteve todos os 88 itens do Johnny's Treasure Trove.",
                    unlocked=False,
                    is_focused=True,
                ),
                AchievementDTO(
                    external_id="M_FF7_04",
                    name="Virtualmente Invencível",
                    description="Concluiu todos os desafios de combate do simulador do Chadley.",
                    unlocked=False,
                    is_focused=True,
                ),
            ],
        ),
        GameDTO(
            external_id="manual_switch_totk",
            source="manual",
            platform_label="Nintendo Switch",
            title="The Legend of Zelda: Tears of the Kingdom",
            playtime_minutes=6900,  # 115.0h
            last_played_at="2026-12-10T17:00:00",
            manual_progress_pct=78.0,
            personal_notes="152 Shrines completas! Faltam algumas Lightroots no Depths e upgrades de armaduras.",
            guide_links="https://www.zeldadungeon.net/tears-of-the-kingdom-walkthrough/",
            is_mock=True,
        ),
        GameDTO(
            external_id="1145350",
            source="steam",
            platform_label="Steam",
            title="Hades II",
            playtime_minutes=0,
            last_played_at=None,
            personal_notes="Na fila para começar logo após platinar Cyberpunk 2077!",
            is_mock=True,
            achievements=[
                AchievementDTO(
                    external_id="ACH_H2_01",
                    name="Morte a Cronos",
                    description="Vença o Titã do Tempo no Submundo.",
                    unlocked=False,
                ),
                AchievementDTO(
                    external_id="ACH_H2_02",
                    name="Filha da Bruxaria",
                    description="Desbloqueie todos os Arcanos.",
                    unlocked=False,
                ),
            ],
        ),
        GameDTO(
            external_id="manual_xbox_forza5",
            source="manual",
            platform_label="Xbox Series X|S",
            title="Forza Horizon 5",
            playtime_minutes=2520,  # 42.0h
            last_played_at="2026-12-15T21:10:00",
            manual_progress_pct=65.0,
            personal_notes="Focando nas conquistas do Eliminator aos fins de semana.",
            is_mock=True,
        ),
    ]


def ensure_mock_data_if_empty(db: Database) -> bool:
    """
    Popula o banco com dados de demonstração apenas se o banco estiver vazio
    e nenhuma Steam API Key tiver sido configurada ainda.
    """
    has_api_key = bool(db.get_setting("steam_api_key", "").strip())
    if db.count_games() == 0 and not has_api_key:
        seed_mock_data(db)
        return True
    return False


def seed_mock_data(db: Database) -> int:
    """Insere (ou restaura) o conjunto completo de jogos mock para teste visual."""
    games = build_mock_games()
    for dto in games:
        db.upsert_game(dto)
    db.set_setting("demo_mode_seeded", "1")
    return len(games)

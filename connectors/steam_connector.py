"""
Conector da Steam v2 com suporte a:
1. Sessão 1-Clique estilo GOG Galaxy / Playnite (`access_token` da WebAPI oficial) —
   não exige API Key nem SteamID64 manual e funciona até em perfis com detalhes restritos.
2. Detecção local da Steam instalada no Windows (jogos instalados + contas locais).
3. Fallback opcional via Steam Web API Key + XML público da comunidade.
4. Busca em lote de capas de jogos modernos (2024–2026+) via `IStoreBrowseService/GetItems/v1`.
"""

from datetime import datetime
import json
from typing import Any, Optional
import xml.etree.ElementTree as ET

import requests

from connectors.base import BaseConnector, ConnectorError, ProgressCallback
from connectors.steam_local import detect_installed_steam_games
from core.models import AchievementDTO, GameDTO


STEAM_API_BASE = "https://api.steampowered.com"


class SteamConnector(BaseConnector):
    """Conector rápido e resiliente para biblioteca, tempo jogado e conquistas da Steam."""

    def __init__(
        self,
        api_key: str = "",
        steam_id64: str = "",
        access_token: str = "",
    ) -> None:
        self.api_key = api_key.strip()
        self.steam_id64 = steam_id64.strip()
        self.access_token = access_token.strip()
        self._session = requests.Session()
        self._session.headers.update({"User-Agent": "TrophyHub-Launcher/2.0"})

    @property
    def source_id(self) -> str:
        return "steam"

    @property
    def display_name(self) -> str:
        return "Steam"

    def configure(
        self,
        api_key: str = "",
        steam_id64: str = "",
        access_token: Optional[str] = None,
    ) -> None:
        self.api_key = api_key.strip()
        self.steam_id64 = steam_id64.strip()
        if access_token is not None:
            self.access_token = access_token.strip()

    @property
    def auth_mode(self) -> str:
        if self.access_token and self.steam_id64:
            return "session_token"
        if self.api_key and self.steam_id64:
            return "api_key"
        if self.steam_id64:
            return "local_public"
        return "none"

    def is_configured(self) -> bool:
        return bool(self.steam_id64) and bool(self.access_token or self.api_key or True)

    def _auth_params(self) -> dict[str, str]:
        """Prioriza o access_token da sessão GOG-style; faz fallback para API Key."""
        if self.access_token:
            return {"access_token": self.access_token}
        if self.api_key:
            return {"key": self.api_key}
        return {}

    def validate_credentials(self) -> tuple[bool, str]:
        if not self.steam_id64 or not self.steam_id64.isdigit() or len(self.steam_id64) != 17:
            return False, "Conecte sua conta Steam ou informe um SteamID64 válido (17 dígitos)."

        # Se tiver access_token (login popup) ou api_key, valida na API oficial
        auth = self._auth_params()
        if auth:
            url = f"{STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/"
            try:
                resp = self._session.get(
                    url,
                    params={**auth, "steamids": self.steam_id64},
                    timeout=10,
                )
                if resp.status_code in (401, 403) and self.access_token and self.api_key:
                    # Token expirou, tenta fallback para API Key
                    resp = self._session.get(
                        url,
                        params={"key": self.api_key, "steamids": self.steam_id64},
                        timeout=10,
                    )
                if resp.status_code in (401, 403):
                    return False, "Sessão da Steam expirada ou chave inválida. Conecte novamente."
                resp.raise_for_status()
                players = resp.json().get("response", {}).get("players", [])
                if players:
                    persona = players[0].get("personaname", "Jogador")
                    return True, f"Conectado à conta Steam '{persona}'."
            except requests.RequestException as exc:
                return False, f"Erro de conexão com a Steam: {exc}"

        # Validação sem chave via perfil XML público
        try:
            xml_resp = self._session.get(
                f"https://steamcommunity.com/profiles/{self.steam_id64}/?xml=1",
                timeout=10,
            )
            if xml_resp.status_code == 200 and "<steamID>" in xml_resp.text:
                root = ET.fromstring(xml_resp.text)
                name = root.findtext("steamID") or "Jogador"
                priv = root.findtext("privacyState") or ""
                if priv != "public":
                    return (
                        False,
                        f"Perfil '{name}' está privado. Use o botão 'Conectar com a Steam' (QR Code/Login) para sincronizar mesmo privado.",
                    )
                return True, f"Perfil público '{name}' detectado."
        except Exception:
            pass

        return False, "Não foi possível validar o perfil Steam."

    def fetch_store_capsules_batch(self, appids: list[str]) -> dict[str, str]:
        """
        Consulta IStoreBrowseService/GetItems/v1 em lotes de 80 jogos de uma só vez
        (não requer API Key!) para obter as URLs oficiais com hash de capas 2024–2026+
        (ex: Forza Horizon 6, RuneScape: Dragonwilds, Path of Exile 2).
        """
        capsule_urls: dict[str, str] = {}
        clean_ids = [int(a) for a in appids if a.isdigit()]
        if not clean_ids:
            return capsule_urls

        url = f"{STEAM_API_BASE}/IStoreBrowseService/GetItems/v1/"
        chunk_size = 80

        for start in range(0, len(clean_ids), chunk_size):
            chunk = clean_ids[start : start + chunk_size]
            payload = {
                "ids": [{"appid": aid} for aid in chunk],
                "context": {"language": "brazilian", "country_code": "BR"},
                "data_request": {"include_assets": True},
            }
            try:
                resp = self._session.get(
                    url,
                    params={"input_json": json.dumps(payload)},
                    timeout=10,
                )
                if resp.status_code != 200:
                    continue
                items = resp.json().get("response", {}).get("store_items", [])
                for item in items:
                    aid_str = str(item.get("appid", ""))
                    assets = item.get("assets") or {}
                    fmt = assets.get("asset_url_format", "")
                    filename = (
                        assets.get("library_capsule_2x")
                        or assets.get("library_capsule")
                        or assets.get("main_capsule")
                        or assets.get("header")
                    )
                    if aid_str and fmt and filename:
                        rel_path = fmt.replace("${FILENAME}", filename).lstrip("/")
                        if not rel_path.startswith("store_item_assets/"):
                            rel_path = f"store_item_assets/{rel_path}"
                        capsule_urls[aid_str] = (
                            f"https://shared.akamai.steamstatic.com/{rel_path}"
                        )
            except Exception:
                continue

        return capsule_urls

    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        """
        Busca rapidamente a lista completa de jogos + status de instalação local + URLs
        oficiais de capa em menos de 2-3 segundos (as conquistas são sincronizadas em
        paralelo logo em seguida pelo SyncService para não travar).
        """
        if not self.steam_id64:
            raise ConnectorError("Conecte sua conta Steam antes de sincronizar.")

        if on_progress:
            on_progress("Buscando biblioteca de jogos na Steam...", 0.08)

        installed_map = detect_installed_steam_games()
        raw_games = self._fetch_owned_games_raw()

        # Caso o usuário tenha usado apenas detecção local sem login e o perfil esteja privado,
        # inclui pelo menos os jogos instalados localmente no PC
        if not raw_games and installed_map:
            raw_games = [
                {"appid": int(aid), "name": title, "playtime_forever": 0}
                for aid, title in installed_map.items()
            ]

        if not raw_games:
            raise ConnectorError(
                "Nenhum jogo retornado pela Steam. Clique em 'Conectar com a Steam' para autenticar via QR Code/Login oficial."
            )

        raw_games.sort(
            key=lambda g: (g.get("rtime_last_played", 0), g.get("playtime_forever", 0)),
            reverse=True,
        )

        appids = [str(g.get("appid", "")) for g in raw_games if g.get("appid")]
        if on_progress:
            on_progress(
                f"Resolvendo artes de capa em alta definição para {len(appids)} jogos...",
                0.22,
            )
        batch_covers = self.fetch_store_capsules_batch(appids)

        results: list[GameDTO] = []
        for idx, item in enumerate(raw_games):
            appid = str(item.get("appid", ""))
            if not appid:
                continue

            title = item.get("name") or installed_map.get(appid) or f"Steam App {appid}"
            playtime_minutes = int(item.get("playtime_forever", 0))
            rtime_last = int(item.get("rtime_last_played", 0) or 0)
            last_played_iso = (
                datetime.fromtimestamp(rtime_last).isoformat(timespec="seconds")
                if rtime_last > 0
                else None
            )

            cover_url = batch_covers.get(
                appid,
                f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/library_600x900.jpg",
            )
            is_installed = appid in installed_map
            initial_status = (
                "playing"
                if (idx < 5 and playtime_minutes >= 30 and rtime_last > 0)
                else "backlog"
            )

            results.append(
                GameDTO(
                    external_id=appid,
                    source=self.source_id,
                    platform_label="Steam",
                    title=title,
                    playtime_minutes=playtime_minutes,
                    cover_url=cover_url,
                    play_status=initial_status,
                    is_installed=is_installed,
                    launch_target=f"steam://rungameid/{appid}",
                    last_played_at=last_played_iso,
                )
            )

        return results

    def _fetch_owned_games_raw(self) -> list[dict[str, Any]]:
        auth = self._auth_params()
        if auth:
            url = f"{STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/"
            params = {
                **auth,
                "steamid": self.steam_id64,
                "include_appinfo": 1,
                "include_played_free_games": 1,
                "skip_unvetted_apps": 0,
                "format": "json",
            }
            try:
                resp = self._session.get(url, params=params, timeout=15)
                if resp.status_code in (401, 403) and self.access_token and self.api_key:
                    params.pop("access_token", None)
                    params["key"] = self.api_key
                    resp = self._session.get(url, params=params, timeout=15)
                if resp.status_code == 200:
                    games = resp.json().get("response", {}).get("games", [])
                    if games:
                        return games
            except requests.RequestException:
                pass

        # Fallback XML público (?tab=all&xml=1)
        try:
            xml_resp = self._session.get(
                f"https://steamcommunity.com/profiles/{self.steam_id64}/games?tab=all&xml=1",
                timeout=15,
            )
            if xml_resp.status_code == 200 and "<gamesList>" in xml_resp.text:
                root = ET.fromstring(xml_resp.text)
                parsed: list[dict[str, Any]] = []
                for g_el in root.findall("./games/game"):
                    aid = g_el.findtext("appID") or ""
                    name = g_el.findtext("name") or ""
                    hrs_raw = (g_el.findtext("hoursOnRecord") or "0").replace(",", "")
                    try:
                        mins = int(float(hrs_raw) * 60)
                    except ValueError:
                        mins = 0
                    if aid.isdigit():
                        parsed.append(
                            {
                                "appid": int(aid),
                                "name": name,
                                "playtime_forever": mins,
                            }
                        )
                return parsed
        except Exception:
            pass

        return []

    def fetch_recently_played_games(self) -> list[dict[str, Any]]:
        """
        Busca leve (1 única chamada) dos jogos Steam jogados nas últimas 2 semanas
        para sincronização automática incremental sem varrer toda a biblioteca.
        """
        if not self.steam_id64:
            return []
        auth_attempts: list[dict[str, str]] = []
        if self.access_token:
            auth_attempts.append({"access_token": self.access_token})
        if self.api_key:
            auth_attempts.append({"key": self.api_key})
        for auth in auth_attempts:
            try:
                resp = self._session.get(
                    f"{STEAM_API_BASE}/IPlayerService/GetRecentlyPlayedGames/v1/",
                    params={
                        **auth,
                        "steamid": self.steam_id64,
                        "count": 15,
                        "format": "json",
                    },
                    timeout=10,
                )
                if resp.status_code == 200:
                    return resp.json().get("response", {}).get("games", []) or []
            except requests.RequestException:
                continue
        return []

    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        """
        Busca conquistas detalhadas de um jogo priorizando a API moderna IPlayerService
        (GetGameAchievements + GetTopAchievementsForGames), que funciona tanto com
        `access_token` quanto com `api_key` mesmo quando ISteamUserStats retorna 403.
        """
        if not self.steam_id64:
            return []

        # 1. Caminho principal moderno: IPlayerService (funciona mesmo em perfis restritos!)
        dtos = self._fetch_achievements_player_service(external_game_id)
        if dtos:
            return dtos

        # 2. Caminho clássico: ISteamUserStats (quando perfil é 100% público)
        dtos = self._fetch_achievements_webapi(external_game_id)
        if dtos:
            return dtos

        # 3. Último fallback: XML público (somente quando não há credenciais autenticadas)
        if not self.access_token and not self.api_key:
            return self._fetch_achievements_public_xml(external_game_id)
        return []

    def _fetch_achievements_player_service(self, appid: str) -> list[AchievementDTO]:
        """
        Combina:
        - IPlayerService/GetGameAchievements/v1/ (lista completa em PT-BR + ícones + raridade)
        - IPlayerService/GetTopAchievementsForGames/v1/ (todas as conquistas desbloqueadas do jogador)
        """
        auth_attempts: list[dict[str, str]] = []
        if self.access_token:
            auth_attempts.append({"access_token": self.access_token})
        if self.api_key:
            auth_attempts.append({"key": self.api_key})
        if not auth_attempts:
            return []

        all_game_achs: list[dict[str, Any]] = []
        unlocked_achs: list[dict[str, Any]] = []

        # 1. Lista completa de conquistas do jogo (schema localizado em PT-BR + internal_key)
        for auth in auth_attempts:
            try:
                r_all = self._session.get(
                    f"{STEAM_API_BASE}/IPlayerService/GetGameAchievements/v1/",
                    params={**auth, "appid": appid, "language": "brazilian"},
                    timeout=9,
                )
                if r_all.status_code != 200:
                    continue
                all_game_achs = r_all.json().get("response", {}).get("achievements", [])
                if not all_game_achs:
                    return []
                break
            except requests.RequestException:
                continue

        if not all_game_achs:
            return []

        # 2. Conquistas desbloqueadas do jogador (tenta cada auth até obter HTTP 200,
        #    evitando retornar 0 desbloqueadas se o access_token expirou mas api_key funciona)
        for auth in auth_attempts:
            try:
                r_un = self._session.get(
                    f"{STEAM_API_BASE}/IPlayerService/GetTopAchievementsForGames/v1/",
                    params={
                        **auth,
                        "steamid": self.steam_id64,
                        "language": "brazilian",
                        "max_achievements": 5000,
                        "appids[0]": appid,
                    },
                    timeout=9,
                )
                if r_un.status_code != 200:
                    continue
                games_resp = r_un.json().get("response", {}).get("games", [])
                if games_resp:
                    unlocked_achs = games_resp[0].get("achievements", [])
                break
            except requests.RequestException:
                continue

        # Mapeia desbloqueadas pela chave única exata da Steam: internal_key == (statid << 8) | bit.
        # NUNCA usar hash de ícone, pois jogos como NFS Heat e rFactor 2 reutilizam o mesmo ícone
        # em dezenas de conquistas diferentes (o que causava falsas platinas 100%).
        unlocked_keys: set[int] = set()
        unlocked_names: set[str] = set()
        for u in unlocked_achs:
            if "statid" in u and "bit" in u:
                try:
                    unlocked_keys.add((int(u["statid"]) << 8) | int(u["bit"]))
                except (ValueError, TypeError):
                    pass
            if u.get("name"):
                unlocked_names.add(str(u["name"]).strip().lower())

        icon_base = f"https://cdn.fastly.steamstatic.com/steamcommunity/public/images/apps/{appid}/"
        dtos: list[AchievementDTO] = []

        for ach in all_game_achs:
            internal_name = str(ach.get("internal_name") or "").strip()
            if not internal_name:
                continue

            loc_name = (ach.get("localized_name") or internal_name).strip()
            loc_desc = (ach.get("localized_desc") or "").strip()
            if not loc_desc and ach.get("hidden"):
                loc_desc = "Conquista secreta"

            icon_hash = str(ach.get("icon") or "").strip()
            icon_gray_hash = str(ach.get("icon_gray") or "").strip()

            internal_key_raw = ach.get("internal_key")
            if internal_key_raw is not None and unlocked_keys:
                try:
                    is_unlocked = int(internal_key_raw) in unlocked_keys
                except (ValueError, TypeError):
                    is_unlocked = loc_name.lower() in unlocked_names
            elif unlocked_keys:
                is_unlocked = False
            else:
                is_unlocked = loc_name.lower() in unlocked_names

            chosen_icon = icon_hash if is_unlocked else (icon_gray_hash or icon_hash)
            icon_url = f"{icon_base}{chosen_icon}" if chosen_icon else ""

            rarity_raw = ach.get("player_percent_unlocked")
            try:
                rarity_pct = round(float(rarity_raw), 1) if rarity_raw is not None else None
            except (ValueError, TypeError):
                rarity_pct = None

            dtos.append(
                AchievementDTO(
                    external_id=internal_name,
                    name=loc_name,
                    description=loc_desc,
                    unlocked=is_unlocked,
                    unlock_time=None,
                    icon_url=icon_url,
                    rarity_pct=rarity_pct,
                )
            )

        return dtos

    def _fetch_achievements_webapi(self, appid: str) -> list[AchievementDTO]:
        auth_attempts: list[dict[str, str]] = []
        if self.access_token:
            auth_attempts.append({"access_token": self.access_token})
        if self.api_key:
            auth_attempts.append({"key": self.api_key})

        if not auth_attempts:
            return []

        raw_player_achs: list[dict[str, Any]] = []
        used_auth: dict[str, str] = {}

        for auth in auth_attempts:
            try:
                p_resp = self._session.get(
                    f"{STEAM_API_BASE}/ISteamUserStats/GetPlayerAchievements/v1/",
                    params={
                        **auth,
                        "steamid": self.steam_id64,
                        "appid": appid,
                        "l": "brazilian",
                    },
                    timeout=9,
                )
                if p_resp.status_code == 200:
                    p_stats = p_resp.json().get("playerstats", {})
                    if p_stats.get("success") and p_stats.get("achievements"):
                        raw_player_achs = p_stats["achievements"]
                        used_auth = auth
                        break
            except requests.RequestException:
                continue

        if not raw_player_achs:
            return []

        # Busca ícones e descrições completas no Schema do jogo
        schema_map: dict[str, dict[str, Any]] = {}
        try:
            s_resp = self._session.get(
                f"{STEAM_API_BASE}/ISteamUserStats/GetSchemaForGame/v2/",
                params={**used_auth, "appid": appid, "l": "brazilian"},
                timeout=9,
            )
            if s_resp.status_code == 200:
                avail = (
                    s_resp.json()
                    .get("game", {})
                    .get("availableGameStats", {})
                    .get("achievements", [])
                )
                for entry in avail:
                    apiname = entry.get("name")
                    if apiname:
                        schema_map[apiname] = entry
        except requests.RequestException:
            pass

        dtos: list[AchievementDTO] = []
        for ach in raw_player_achs:
            apiname = str(ach.get("apiname", ""))
            if not apiname:
                continue
            meta = schema_map.get(apiname, {})
            display_name = ach.get("name") or meta.get("displayName") or apiname
            description = (
                ach.get("description")
                or meta.get("description")
                or ("Conquista secreta" if meta.get("hidden") else "")
            )
            unlocked = bool(ach.get("achieved", 0) == 1)
            unlock_ts = int(ach.get("unlocktime", 0) or 0)
            unlock_str = (
                datetime.fromtimestamp(unlock_ts).strftime("%Y-%m-%d %H:%M")
                if unlocked and unlock_ts > 0
                else None
            )
            icon_url = meta.get("icon", "") if unlocked else meta.get("icongray", "")

            dtos.append(
                AchievementDTO(
                    external_id=apiname,
                    name=display_name,
                    description=description,
                    unlocked=unlocked,
                    unlock_time=unlock_str,
                    icon_url=icon_url,
                )
            )
        return dtos

    def _fetch_achievements_public_xml(self, appid: str) -> list[AchievementDTO]:
        try:
            resp = self._session.get(
                f"https://steamcommunity.com/profiles/{self.steam_id64}/stats/{appid}/?xml=1",
                timeout=9,
            )
            if resp.status_code != 200 or "<achievements>" not in resp.text:
                return []
            root = ET.fromstring(resp.text)
            dtos: list[AchievementDTO] = []
            for el in root.findall("./achievements/achievement"):
                closed = el.attrib.get("closed", "0") == "1"
                apiname = el.findtext("apiname") or ""
                name = el.findtext("name") or apiname
                desc = el.findtext("description") or ""
                icon = (
                    el.findtext("iconClosed")
                    if closed
                    else el.findtext("iconOpen")
                ) or ""
                ts_raw = el.findtext("unlockTimestamp") or "0"
                unlock_str = None
                if closed and ts_raw.isdigit() and int(ts_raw) > 0:
                    unlock_str = datetime.fromtimestamp(int(ts_raw)).strftime(
                        "%Y-%m-%d %H:%M"
                    )
                if apiname:
                    dtos.append(
                        AchievementDTO(
                            external_id=apiname,
                            name=name,
                            description=desc,
                            unlocked=closed,
                            unlock_time=unlock_str,
                            icon_url=icon,
                        )
                    )
            return dtos
        except Exception:
            return []

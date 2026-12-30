"""
Conector da PlayStation Network (PSN — PS5, PS4, PS3, PS Vita).
Suporta 3 modos de conexão sem exigir senha salva no app:
1. Token NPSSO (colado do navegador já logado ou capturado via Popup Oficial Sony no Electron)
   -> Biblioteca completa, tempo jogado real (PS4/PS5), troféus em PT-BR e platinas exatas via PSNAWP.
2. Busca pública por PSN Online ID usando NPSSO (conta própria ou secundária)
   -> Consulta qualquer perfil público na PSN sem precisar de login daquela conta.
3. Busca pública por PSN Online ID sem NPSSO (fallback HTML em PSNProfiles)
   -> Tenta importar jogos e progresso de perfis 100% públicos (sujeito a proteção anti-bot do site).
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
import html as html_lib
import re
from typing import Any, Optional

import requests

from connectors.base import BaseConnector, ConnectorError, ProgressCallback
from core.models import AchievementDTO, GameDTO

try:
    from psnawp_api import PSNAWP
    from psnawp_api.core.psnawp_exceptions import (
        PSNAWPAuthenticationError,
        PSNAWPForbiddenError,
        PSNAWPNotFoundError,
    )
    from psnawp_api.models.trophies import PlatformType

    _HAS_PSNAWP = True
except Exception:
    _HAS_PSNAWP = False
    PSNAWP = None  # type: ignore[assignment]
    PlatformType = None  # type: ignore[assignment]


_PLATFORM_LABEL_MAP = {
    "PS5": "PS5",
    "PS4": "PS4",
    "PS3": "PS3",
    "PS_VITA": "PS Vita",
    "PSVITA": "PS Vita",
    "VITA": "PS Vita",
    "PSPC": "PlayStation PC",
}

_TROPHY_TYPE_PREFIX = {
    "platinum": "[Platina]",
    "gold": "[Ouro]",
    "silver": "[Prata]",
    "bronze": "[Bronze]",
}


def _normalize_title_key(name: str) -> str:
    cleaned = re.sub(r"[™®©:\-–—'\"!?.,/()\[\]]+", " ", (name or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _pick_primary_platform(platforms: Any) -> tuple[str, str]:
    """
    Recebe `title_platform` (set[PlatformType] ou lista) e retorna
    (platform_label_amigavel, platform_enum_name).
    Prioriza PS5 > PS4 > PS3 > PS_VITA.
    """
    names: list[str] = []
    if platforms:
        for p in platforms:
            pname = getattr(p, "name", str(p)).upper()
            names.append(pname)

    for pref in ("PS5", "PS4", "PS3", "PS_VITA", "PSPC"):
        if pref in names:
            return _PLATFORM_LABEL_MAP.get(pref, pref), pref

    if names:
        first = names[0]
        return _PLATFORM_LABEL_MAP.get(first, first), first
    return "PS5", "PS5"


def _duration_to_minutes(dur: Any) -> int:
    if isinstance(dur, timedelta):
        return max(0, int(dur.total_seconds() // 60))
    if isinstance(dur, (int, float)):
        return max(0, int(dur))
    return 0


class PSNConnector(BaseConnector):
    """Conector PlayStation Network (PS5 / PS4 / PS3 / PS Vita)."""

    def __init__(
        self,
        npsso: str = "",
        online_id: str = "",
        auth_mode: str = "",
    ) -> None:
        self.npsso = npsso.strip()
        self.online_id = online_id.strip()
        self.auth_mode = auth_mode.strip()  # 'npsso' | 'popup' | 'public_id'
        self._client_cache: Any = None
        self._client_npsso: str = ""
        self._http = requests.Session()
        self._http.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/131.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
            }
        )

    @property
    def source_id(self) -> str:
        return "psn"

    @property
    def display_name(self) -> str:
        return "PlayStation Network (PSN)"

    @property
    def is_available(self) -> bool:
        return True

    def configure(
        self, npsso: str = "", online_id: str = "", auth_mode: str = ""
    ) -> None:
        new_npsso = npsso.strip()
        if new_npsso != self._client_npsso:
            self._client_cache = None
            self._client_npsso = ""
        self.npsso = new_npsso
        self.online_id = online_id.strip()
        self.auth_mode = auth_mode.strip()

    def is_configured(self) -> bool:
        return bool(self.npsso or self.online_id)

    def _get_psnawp(self) -> Any:
        if not _HAS_PSNAWP:
            raise ConnectorError(
                "Biblioteca PSNAWP não está instalada. Execute: pip install PSNAWP"
            )
        if not self.npsso:
            raise ConnectorError("Token NPSSO não configurado.")
        if self._client_cache is not None and self._client_npsso == self.npsso:
            return self._client_cache
        psnawp = PSNAWP(
            npsso_cookie=self.npsso,
            headers={"Accept-Language": "pt-BR"},
        )
        self._client_cache = psnawp
        self._client_npsso = self.npsso
        return psnawp

    def validate_credentials(self) -> tuple[bool, str]:
        """Valida o token NPSSO ou o PSN Online ID público."""
        if self.npsso:
            if len(self.npsso) < 32:
                return (
                    False,
                    "Código NPSSO inválido (o token oficial da Sony tem 64 caracteres).",
                )
            try:
                psnawp = self._get_psnawp()
                me = psnawp.me()
                my_id = str(getattr(me, "online_id", "") or "")
                if self.online_id and self.online_id.lower() != my_id.lower():
                    target = psnawp.user(online_id=self.online_id)
                    return (
                        True,
                        f"Conectado via NPSSO ({my_id}) consultando perfil público '{target.online_id}'.",
                    )
                self.online_id = my_id
                return True, f"Conta PlayStation conectada: {my_id}"
            except Exception as exc:
                msg = str(exc)
                if _HAS_PSNAWP and isinstance(exc, PSNAWPAuthenticationError):
                    return (
                        False,
                        "Token NPSSO expirado ou inválido. Gere um novo em ca.account.sony.com/api/v1/ssocookie.",
                    )
                if _HAS_PSNAWP and isinstance(exc, PSNAWPNotFoundError):
                    return (
                        False,
                        f"PSN Online ID '{self.online_id}' não encontrado na PlayStation Network.",
                    )
                return False, f"Não foi possível conectar à PSN: {msg}"

        if self.online_id:
            # Modo busca pública pura sem NPSSO (PSNProfiles)
            ok, msg, _ = self._probe_public_psnprofiles(self.online_id)
            return ok, msg

        return False, "Informe o código NPSSO ou um PSN Online ID público."

    def _get_authenticated_info(self) -> tuple[str, str]:
        """Retorna (online_id, account_id) da conta autenticada via NPSSO."""
        psnawp = self._get_psnawp()
        me = psnawp.me()
        return (
            str(getattr(me, "online_id", "") or ""),
            str(getattr(me, "account_id", "") or ""),
        )

    def fetch_library(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        if not self.is_configured():
            raise ConnectorError("Conecte sua conta PlayStation antes de sincronizar.")

        if self.npsso:
            return self._fetch_library_psnawp(on_progress=on_progress)

        return self._fetch_library_public_psnprofiles(on_progress=on_progress)

    def _fetch_library_psnawp(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        if on_progress:
            on_progress("Conectando à PlayStation Network...", 0.08)

        try:
            psnawp = self._get_psnawp()
            me = psnawp.me()
            my_online_id = str(getattr(me, "online_id", "") or "")
            use_other_user = bool(
                self.online_id
                and my_online_id
                and self.online_id.lower() != my_online_id.lower()
            )
            target = (
                psnawp.user(online_id=self.online_id) if use_other_user else me
            )
        except Exception as exc:
            if _HAS_PSNAWP and isinstance(exc, PSNAWPAuthenticationError):
                raise ConnectorError(
                    "Seu código NPSSO expirou. Clique em Conexões para atualizar o código NPSSO."
                ) from exc
            if _HAS_PSNAWP and isinstance(exc, PSNAWPNotFoundError):
                raise ConnectorError(
                    f"PSN Online ID '{self.online_id}' não encontrado na PSN."
                ) from exc
            raise ConnectorError(f"Erro ao autenticar na PSN: {exc}") from exc

        # 1. Tempo jogado real + title_id (PPSA/CUSA) para buscar artes 4K oficiais da Sony
        playtime_by_title_id: dict[str, tuple[int, Optional[str], str, str]] = {}
        playtime_by_name: dict[str, tuple[int, Optional[str], str, str]] = {}
        if not use_other_user:
            if on_progress:
                on_progress("Buscando tempo jogado na PlayStation Network...", 0.14)
            try:
                for stat in me.title_stats(limit=500):
                    mins = _duration_to_minutes(getattr(stat, "play_duration", None))
                    last_dt = getattr(stat, "last_played_date_time", None)
                    last_iso = (
                        last_dt.isoformat(timespec="seconds")
                        if isinstance(last_dt, datetime)
                        else None
                    )
                    img = str(getattr(stat, "image_url", "") or "")
                    tid = str(getattr(stat, "title_id", "") or "")
                    tname = _normalize_title_key(str(getattr(stat, "name", "") or ""))
                    if tid:
                        playtime_by_title_id[tid] = (mins, last_iso, img, tid)
                    if tname:
                        prev = playtime_by_name.get(tname)
                        if not prev or mins > prev[0]:
                            playtime_by_name[tname] = (mins, last_iso, img, tid)
            except Exception:
                # title_stats é opcional; segue mesmo se a Sony limitar o endpoint
                pass

        # 2. Títulos de troféus (PS5 / PS4 / PS3 / PS Vita)
        if on_progress:
            on_progress("Carregando jogos e progresso de troféus da PSN...", 0.20)

        try:
            titles = list(target.trophy_titles(limit=500))
        except Exception as exc:
            if _HAS_PSNAWP and isinstance(exc, PSNAWPForbiddenError):
                raise ConnectorError(
                    "Os troféus desta conta PSN estão configurados como privados."
                ) from exc
            raise ConnectorError(f"Erro ao carregar jogos da PSN: {exc}") from exc

        # 3. Monta a biblioteca instantaneamente (< 3s) guardando `platform_title_id`
        #    para que as artes 4K (GAMEHUB_COVER_ART, LOGO, PORTRAIT_BANNER) sejam
        #    enriquecidas progressivamente em background e sob demanda sem travar a 1ª sync!
        results: list[GameDTO] = []
        seen_ext: set[str] = set()

        for t in titles:
            np_comm = str(getattr(t, "np_communication_id", "") or "").strip()
            if not np_comm:
                continue
            plat_label, plat_enum = _pick_primary_platform(
                getattr(t, "title_platform", None)
            )
            ext_id = f"{np_comm}|{plat_enum}"
            if ext_id in seen_ext:
                continue
            seen_ext.add(ext_id)

            title_name = str(getattr(t, "title_name", "") or f"PSN {np_comm}").strip()
            icon_url = str(getattr(t, "title_icon_url", "") or "").strip()
            np_title_id = str(getattr(t, "np_title_id", "") or "").strip()

            mins = 0
            last_iso: Optional[str] = None
            matched_tid = np_title_id
            stat_match = (
                playtime_by_title_id.get(np_title_id) if np_title_id else None
            ) or playtime_by_name.get(_normalize_title_key(title_name))
            if stat_match:
                mins, last_iso, stat_img, st_tid = stat_match
                if not icon_url and stat_img:
                    icon_url = stat_img
                if st_tid:
                    matched_tid = st_tid

            if not last_iso:
                upd_dt = getattr(t, "last_updated_datetime", None)
                if isinstance(upd_dt, datetime):
                    last_iso = upd_dt.isoformat(timespec="seconds")

            progress_val = float(getattr(t, "progress", 0) or 0)
            earned = getattr(t, "earned_trophies", None)
            has_plat_earned = (
                bool(getattr(earned, "platinum", 0) or 0) if earned else False
            )
            play_status = (
                "platinum"
                if (has_plat_earned or progress_val >= 100.0)
                else ("playing" if progress_val > 0 else "backlog")
            )

            results.append(
                GameDTO(
                    external_id=ext_id,
                    source=self.source_id,
                    platform_label=plat_label,
                    title=title_name,
                    playtime_minutes=mins,
                    cover_url=icon_url,
                    platform_title_id=matched_tid,
                    manual_progress_pct=round(progress_val, 1),
                    play_status=play_status,
                    is_installed=False,
                    launch_target="",
                    last_played_at=last_iso,
                )
            )

        return results

    def fetch_recent_trophy_titles(
        self, limit: int = 10
    ) -> list[dict[str, Any]]:
        """
        Busca leve (1 única requisição) dos N jogos mais recentes na PlayStation Network
        para checagem incremental em segundo plano sem sobrecarregar o rate limit da Sony.
        """
        if not self.npsso or not _HAS_PSNAWP:
            return []
        try:
            psnawp = self._get_psnawp()
            me = psnawp.me()
            my_online_id = str(getattr(me, "online_id", "") or "")
            use_other = bool(
                self.online_id
                and my_online_id
                and self.online_id.lower() != my_online_id.lower()
            )
            target = psnawp.user(online_id=self.online_id) if use_other else me

            out: list[dict[str, Any]] = []
            for t in target.trophy_titles(limit=limit, page_size=min(limit, 50)):
                np_comm = str(getattr(t, "np_communication_id", "") or "").strip()
                if not np_comm:
                    continue
                plat_label, plat_enum = _pick_primary_platform(
                    getattr(t, "title_platform", None)
                )
                earned = getattr(t, "earned_trophies", None)
                defined = getattr(t, "defined_trophies", None)
                earned_sum = 0
                defined_sum = 0
                has_plat = False
                if earned:
                    earned_sum = (
                        int(getattr(earned, "bronze", 0) or 0)
                        + int(getattr(earned, "silver", 0) or 0)
                        + int(getattr(earned, "gold", 0) or 0)
                        + int(getattr(earned, "platinum", 0) or 0)
                    )
                    has_plat = bool(getattr(earned, "platinum", 0) or 0)
                if defined:
                    defined_sum = (
                        int(getattr(defined, "bronze", 0) or 0)
                        + int(getattr(defined, "silver", 0) or 0)
                        + int(getattr(defined, "gold", 0) or 0)
                        + int(getattr(defined, "platinum", 0) or 0)
                    )
                upd_dt = getattr(t, "last_updated_datetime", None)
                out.append(
                    {
                        "external_id": f"{np_comm}|{plat_enum}",
                        "platform_label": plat_label,
                        "title": str(getattr(t, "title_name", "") or "").strip(),
                        "progress": float(getattr(t, "progress", 0) or 0),
                        "earned_count": earned_sum,
                        "defined_count": defined_sum,
                        "has_platinum": has_plat,
                        "last_updated": (
                            upd_dt.isoformat(timespec="seconds")
                            if isinstance(upd_dt, datetime)
                            else None
                        ),
                    }
                )
            return out
        except Exception:
            return []

    def fetch_title_media(
        self, title_id: str, platform_enum_name: str = "PS5"
    ) -> tuple[str, str, str]:
        """
        Consulta Sony GameTitle.get_details(country='US', language='en') e retorna
        (hero_url, logo_url, portrait_url) com as artes oficiais 4K do PS5/PS4.
        """
        if not title_id or not self.npsso or not _HAS_PSNAWP:
            return "", "", ""
        try:
            platform = getattr(PlatformType, platform_enum_name, PlatformType.PS5)
            psnawp = self._get_psnawp()
            gt = psnawp.game_title(
                title_id=title_id, platform=platform, account_id="me"
            )
            det = gt.get_details(country="US", language="en")
            if not det or not isinstance(det, list):
                return "", "", ""
            images = det[0].get("media", {}).get("images", [])
            by_type: dict[str, str] = {}
            for im in images:
                if not isinstance(im, dict):
                    continue
                itype = str(im.get("type") or "").upper()
                url = str(im.get("url") or "").strip()
                if itype and url and itype not in by_type:
                    by_type[itype] = url

            hero_url = (
                by_type.get("GAMEHUB_COVER_ART")
                or by_type.get("BACKGROUND_LAYER_ART")
                or by_type.get("SCREENSHOT")
                or ""
            )
            logo_url = by_type.get("LOGO") or ""
            portrait_url = (
                by_type.get("PORTRAIT_BANNER")
                or by_type.get("MASTER")
                or by_type.get("FOUR_BY_THREE_BANNER")
                or ""
            )
            return hero_url, logo_url, portrait_url
        except Exception:
            return "", "", ""

    def fetch_achievements(self, external_game_id: str) -> list[AchievementDTO]:
        """Busca a lista completa de troféus de um jogo PSN (com raridade e data)."""
        if not self.npsso or not _HAS_PSNAWP:
            return []

        parts = external_game_id.split("|", 1)
        np_comm = parts[0].strip()
        plat_name = parts[1].strip().upper() if len(parts) > 1 else "PS5"
        if not np_comm:
            return []

        try:
            platform = getattr(PlatformType, plat_name, PlatformType.PS5)
            psnawp = self._get_psnawp()
            me = psnawp.me()
            my_online_id = str(getattr(me, "online_id", "") or "")
            use_other_user = bool(
                self.online_id
                and my_online_id
                and self.online_id.lower() != my_online_id.lower()
            )
            target = (
                psnawp.user(online_id=self.online_id) if use_other_user else me
            )

            trophies_iter = target.trophies(
                np_communication_id=np_comm,
                platform=platform,
                include_progress=True,
                trophy_group_id="all",
            )

            dtos: list[AchievementDTO] = []
            for tr in trophies_iter:
                tid = getattr(tr, "trophy_id", None)
                if tid is None:
                    continue
                t_type_raw = getattr(getattr(tr, "trophy_type", None), "name", "")
                t_type_key = str(t_type_raw or "").lower()
                prefix = _TROPHY_TYPE_PREFIX.get(t_type_key, "")

                raw_name = str(getattr(tr, "trophy_name", "") or f"Troféu #{tid}").strip()
                raw_desc = str(getattr(tr, "trophy_detail", "") or "").strip()
                if not raw_desc and getattr(tr, "trophy_hidden", False):
                    raw_desc = "Troféu secreto"
                full_desc = f"{prefix} {raw_desc}".strip() if prefix else raw_desc

                earned = bool(getattr(tr, "earned", False))
                earned_dt = getattr(tr, "earned_date_time", None)
                unlock_str = (
                    earned_dt.strftime("%d/%m/%Y")
                    if isinstance(earned_dt, datetime)
                    else None
                )

                icon_url = str(getattr(tr, "trophy_icon_url", "") or "").strip()
                rate_raw = getattr(tr, "trophy_earn_rate", None)
                try:
                    rarity_pct = round(float(rate_raw), 1) if rate_raw is not None else None
                except (ValueError, TypeError):
                    rarity_pct = None

                dtos.append(
                    AchievementDTO(
                        external_id=f"{np_comm}_{tid}",
                        name=raw_name,
                        description=full_desc,
                        unlocked=earned,
                        unlock_time=unlock_str,
                        icon_url=icon_url,
                        rarity_pct=rarity_pct,
                    )
                )

            return dtos
        except Exception:
            return []

    # ------------------------------------------------------------------
    # Modo 3: Busca Pública por PSN Online ID sem NPSSO (best-effort HTML)
    # ------------------------------------------------------------------

    def _probe_public_psnprofiles(
        self, online_id: str
    ) -> tuple[bool, str, str]:
        safe_id = re.sub(r"[^A-Za-z0-9_\-]", "", online_id.strip())
        if not safe_id:
            return False, "Informe um PSN Online ID válido.", ""
        url = f"https://psnprofiles.com/{safe_id}"
        try:
            resp = self._http.get(url, timeout=12)
            if resp.status_code == 404:
                return (
                    False,
                    f"Perfil público '{safe_id}' não encontrado no PSNProfiles.",
                    "",
                )
            if resp.status_code in (403, 429, 503) or "cf-browser-verification" in resp.text:
                return (
                    False,
                    (
                        "O PSNProfiles bloqueou a consulta pública automática (proteção anti-bot). "
                        "Use o modo 'Colar Código NPSSO' ou 'Janela Oficial Sony' para sincronizar direto da Sony."
                    ),
                    "",
                )
            if resp.status_code != 200:
                return (
                    False,
                    f"Erro HTTP {resp.status_code} ao consultar perfil público '{safe_id}'.",
                    "",
                )
            if "gamesTable" not in resp.text:
                return (
                    False,
                    f"Perfil '{safe_id}' não possui lista pública visível no PSNProfiles (verifique a privacidade ou use NPSSO).",
                    "",
                )
            return True, f"Perfil público '{safe_id}' encontrado!", resp.text
        except requests.RequestException as exc:
            return False, f"Falha de rede ao consultar perfil público: {exc}", ""

    def _fetch_library_public_psnprofiles(
        self, on_progress: Optional[ProgressCallback] = None
    ) -> list[GameDTO]:
        if on_progress:
            on_progress(f"Buscando perfil público '{self.online_id}'...", 0.15)
        ok, msg, html_text = self._probe_public_psnprofiles(self.online_id)
        if not ok:
            raise ConnectorError(msg)

        results: list[GameDTO] = []
        # Extrai linhas de jogos da tabela #gamesTable
        row_matches = re.findall(
            r'<tr[^>]*>(.*?)</tr>', html_text, flags=re.IGNORECASE | re.DOTALL
        )
        for idx, row_html in enumerate(row_matches):
            title_m = re.search(
                r'class="title"[^>]*href="/trophies/([^"]+)"[^>]*>([^<]+)</a>',
                row_html,
                flags=re.IGNORECASE,
            )
            if not title_m:
                continue
            slug = title_m.group(1).strip()
            title = html_lib.unescape(title_m.group(2)).strip()

            img_m = re.search(r'<img[^>]+src="([^"]+)"', row_html, flags=re.IGNORECASE)
            cover_url = img_m.group(1).strip() if img_m else ""

            pct_m = re.search(r'class="progress-bar"[^>]*>.*?<span>(\d+)%</span>', row_html, flags=re.IGNORECASE | re.DOTALL)
            pct = float(pct_m.group(1)) if pct_m else 0.0

            plat_m = re.search(
                r'class="tag platform[^"]*"[^>]*>([^<]+)</span>',
                row_html,
                flags=re.IGNORECASE,
            )
            plat_raw = plat_m.group(1).strip().upper() if plat_m else "PS5"
            plat_label = _PLATFORM_LABEL_MAP.get(plat_raw, plat_raw)

            has_plat = "platinum earned" in row_html.lower() or pct >= 100.0
            status = "platinum" if has_plat else ("playing" if pct > 0 else "backlog")

            results.append(
                GameDTO(
                    external_id=f"psnp_{slug or idx}",
                    source=self.source_id,
                    platform_label=plat_label,
                    title=title,
                    playtime_minutes=0,
                    cover_url=cover_url,
                    manual_progress_pct=pct,
                    play_status=status,
                    is_installed=False,
                    launch_target="",
                )
            )

        if not results:
            raise ConnectorError(
                "Nenhum jogo público encontrado na página. Use o código NPSSO para sincronização completa direto da Sony."
            )
        return results

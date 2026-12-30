"""
Serviço de Descoberta da Loja Steam para o TrophyHub:
1. Promoções mais vendidas em R$ com menor preço histórico calculado em R$ (Brasil) + link SteamDB.
2. Calendário Diário de Lançamentos filtrado por relevância/wishlists (AAA + indies de destaque, sem demos/poluição).
3. Página Completa de Jogo da Loja Steam (screenshots HD, trailers, descrição, Metacritic, avaliações recentes e gerais, requisitos PC e cor dominante).
4. Integração com Lista de Desejos oficial da Steam (IWishlistService).
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import html
from io import BytesIO
import json
import re
import time
from typing import Any, Optional

from PIL import Image
import requests

from core.cover_manager import extract_dominant_color


STEAM_API_BASE = "https://api.steampowered.com"
CACHE_TTL_SECONDS = 900  # 15 minutos
_TAG_RE = re.compile(r"<[^>]+>")


def _strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = re.sub(r"(?i)<br\s*/?>", "\n", raw)
    text = re.sub(r"(?i)</p>|</li>|</div>|</h[1-6]>", "\n", text)
    text = re.sub(r"(?i)<li[^>]*>", "• ", text)
    text = _TAG_RE.sub("", text)
    text = html.unescape(text)
    lines = [line.strip() for line in text.splitlines()]
    cleaned = "\n".join(line for line in lines if line)
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def _build_asset_url(assets: dict[str, Any], prefer_vertical: bool = False) -> str:
    fmt = assets.get("asset_url_format", "")
    if prefer_vertical:
        filename = (
            assets.get("library_capsule_2x")
            or assets.get("library_capsule")
            or assets.get("main_capsule")
            or assets.get("header")
        )
    else:
        filename = (
            assets.get("header")
            or assets.get("main_capsule")
            or assets.get("small_capsule")
            or assets.get("library_capsule")
        )
    if not fmt or not filename:
        return ""
    rel = fmt.replace("${FILENAME}", filename).lstrip("/")
    if not rel.startswith("store_item_assets/"):
        rel = f"store_item_assets/{rel}"
    return f"https://shared.akamai.steamstatic.com/{rel}"


def _format_brl(cents: int) -> str:
    if cents <= 0:
        return "Grátis"
    reais = cents / 100.0
    return f"R$ {reais:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _is_low_quality_title(title: str) -> bool:
    low = title.lower().strip()
    blocked_suffixes = (" demo", " prologue", " playtest", " soundtrack", " artbook", " ost")
    if any(low.endswith(s) for s in blocked_suffixes):
        return True
    if "playtest" in low or "server" == low:
        return True
    return False


class SteamStoreDiscoveryService:
    """Fornece Promoções (R$), Calendário curado, Página de Loja Steam e Wishlist sync."""

    def __init__(self) -> None:
        self._http = requests.Session()
        self._http.headers.update({"User-Agent": "TrophyHub-Launcher/2.0"})
        self._deals_cache: tuple[float, list[dict[str, Any]]] = (0.0, [])
        self._releases_cache: tuple[float, dict[str, Any]] = (0.0, {})
        self._app_detail_cache: dict[int, tuple[float, dict[str, Any]]] = {}

    # ------------------------------------------------------------------
    # 1. PROMOÇÕES MAIS VENDIDAS DA STEAM + MENOR PREÇO HISTÓRICO EM R$ (BR)
    # ------------------------------------------------------------------

    def get_top_deals(self, force_refresh: bool = False) -> list[dict[str, Any]]:
        now = time.time()
        if not force_refresh and self._deals_cache[1] and (now - self._deals_cache[0] < CACHE_TTL_SECONDS):
            return self._deals_cache[1]

        deals_by_id: dict[int, dict[str, Any]] = {}

        # A. Destaques oficiais de ofertas em BRL (featuredcategories -> specials)
        try:
            r_feat = self._http.get(
                "https://store.steampowered.com/api/featuredcategories/",
                params={"cc": "br", "l": "brazilian"},
                timeout=10,
            )
            if r_feat.ok:
                for item in r_feat.json().get("specials", {}).get("items", []):
                    aid = int(item.get("id") or 0)
                    disc = int(item.get("discount_percent") or 0)
                    if aid <= 0 or disc <= 0 or aid in deals_by_id:
                        continue
                    orig_c = int(item.get("original_price") or 0)
                    final_c = int(item.get("final_price") or 0)
                    deals_by_id[aid] = {
                        "appid": aid,
                        "title": item.get("name", f"App {aid}"),
                        "discount_pct": disc,
                        "original_price_cents": orig_c,
                        "final_price_cents": final_c,
                        "original_price": _format_brl(orig_c),
                        "final_price": _format_brl(final_c),
                        "header_url": item.get("large_capsule_image") or item.get("header_image") or "",
                        "poster_url": f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{aid}/library_600x900.jpg",
                        "review_percent": None,
                        "review_label": "",
                        "short_description": "",
                        "store_url": f"https://store.steampowered.com/app/{aid}/",
                        "steamdb_url": f"https://steamdb.info/app/{aid}/",
                        "historical_low_brl": None,
                        "historical_low_date": None,
                        "is_historical_low": False,
                    }
        except Exception:
            pass

        # B. Mais vendidos em promoção (IStoreQueryService sort=12 Top Sellers + only_discounted)
        try:
            query_payload = {
                "query_name": "trophyhub_top_deals",
                "context": {"language": "brazilian", "country_code": "BR"},
                "query": {
                    "start": 0,
                    "count": 48,
                    "sort": 12,
                    "filters": {
                        "price_filters": {"only_discounted": True},
                        "type_filters": {"include_games": True},
                    },
                },
                "data_request": {
                    "include_assets": True,
                    "include_basic_info": True,
                    "include_reviews": True,
                },
            }
            r_q = self._http.get(
                f"{STEAM_API_BASE}/IStoreQueryService/Query/v1/",
                params={"input_json": json.dumps(query_payload)},
                timeout=10,
            )
            if r_q.ok:
                for item in r_q.json().get("response", {}).get("store_items", []):
                    aid = int(item.get("appid") or 0)
                    bpo = item.get("best_purchase_option") or {}
                    disc = int(bpo.get("discount_pct") or 0)
                    if aid <= 0 or disc <= 0:
                        continue

                    assets = item.get("assets") or {}
                    rev = (item.get("reviews") or {}).get("summary_filtered") or {}
                    basic = item.get("basic_info") or {}
                    header_u = _build_asset_url(assets, prefer_vertical=False)
                    poster_u = _build_asset_url(assets, prefer_vertical=True)

                    orig_c = int(bpo.get("original_price_in_cents") or 0)
                    final_c = int(bpo.get("final_price_in_cents") or 0)
                    orig_fmt = bpo.get("formatted_original_price") or _format_brl(orig_c)
                    final_fmt = bpo.get("formatted_final_price") or _format_brl(final_c)

                    existing = deals_by_id.get(aid)
                    deals_by_id[aid] = {
                        "appid": aid,
                        "title": item.get("name") or (existing["title"] if existing else f"App {aid}"),
                        "discount_pct": disc,
                        "original_price_cents": orig_c,
                        "final_price_cents": final_c,
                        "original_price": orig_fmt,
                        "final_price": final_fmt,
                        "header_url": header_u or (existing["header_url"] if existing else ""),
                        "poster_url": poster_u or (existing["poster_url"] if existing else header_u),
                        "review_percent": rev.get("percent_positive"),
                        "review_label": rev.get("review_score_label") or "",
                        "short_description": basic.get("short_description") or "",
                        "store_url": f"https://store.steampowered.com/app/{aid}/",
                        "steamdb_url": f"https://steamdb.info/app/{aid}/",
                        "historical_low_brl": None,
                        "historical_low_date": None,
                        "is_historical_low": False,
                    }
        except Exception:
            pass

        deals_list = list(deals_by_id.values())[:28]

        # C. Enriquece os top 18 com menor preço histórico em R$ (Brasil)
        self._enrich_deals_brl_low(deals_list[:18])

        self._deals_cache = (now, deals_list)
        return deals_list

    def _compute_brl_historical_low(
        self, appid: int, original_brl_cents: int, final_brl_cents: int
    ) -> tuple[Optional[str], Optional[str], bool]:
        """
        Calcula o menor preço histórico regional em Reais (R$) combinando o
        desconto histórico máximo registrado na Steam com o preço base brasileiro em R$.
        """
        try:
            r = self._http.get(
                "https://www.cheapshark.com/api/1.0/deals",
                params={"storeID": 1, "steamAppID": appid, "pageSize": 1},
                timeout=5,
            )
            if not r.ok:
                return None, None, False
            arr = r.json()
            if not arr:
                return None, None, False

            cs_game_id = arr[0].get("gameID")
            sale_usd = float(arr[0].get("salePrice") or 0)
            normal_usd = float(arr[0].get("normalPrice") or 0)
            if not cs_game_id or normal_usd <= 0:
                return None, None, False

            rg = self._http.get(
                "https://www.cheapshark.com/api/1.0/games",
                params={"id": cs_game_id},
                timeout=5,
            )
            if not rg.ok:
                return None, None, False

            cheapest = rg.json().get("cheapestPriceEver") or {}
            low_str = cheapest.get("price")
            low_ts = int(cheapest.get("date") or 0)
            if not low_str:
                return None, None, False

            low_usd = float(low_str)
            low_date = (
                datetime.fromtimestamp(low_ts).strftime("%d/%m/%Y")
                if low_ts > 0
                else None
            )

            is_low = bool(sale_usd > 0 and sale_usd <= (low_usd * 1.03))
            if is_low and final_brl_cents > 0:
                return _format_brl(final_brl_cents), low_date, True

            if original_brl_cents > 0:
                ratio = max(0.02, min(1.0, low_usd / normal_usd))
                est_brl_cents = int(round(original_brl_cents * ratio))
                if final_brl_cents > 0 and final_brl_cents < est_brl_cents:
                    est_brl_cents = final_brl_cents
                    is_low = True
                return _format_brl(est_brl_cents), low_date, is_low

            return None, low_date, is_low
        except Exception:
            return None, None, False

    def _enrich_deals_brl_low(self, deals: list[dict[str, Any]]) -> None:
        def worker(deal: dict[str, Any]) -> None:
            low_brl, low_date, is_low = self._compute_brl_historical_low(
                deal["appid"],
                deal.get("original_price_cents", 0),
                deal.get("final_price_cents", 0),
            )
            deal["historical_low_brl"] = low_brl
            deal["historical_low_date"] = low_date
            deal["is_historical_low"] = is_low

        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(worker, deals))

    # ------------------------------------------------------------------
    # 2. CALENDÁRIO CURADO DE LANÇAMENTOS RELEVANTES (AAA + INDIES BONS)
    # ------------------------------------------------------------------

    def get_release_calendar(self, force_refresh: bool = False) -> dict[str, Any]:
        now = time.time()
        if not force_refresh and self._releases_cache[1] and (now - self._releases_cache[0] < CACHE_TTL_SECONDS):
            return self._releases_cache[1]

        today_iso = datetime.now().strftime("%Y-%m-%d")
        now_ts = int(now)

        upcoming_map: dict[int, dict[str, Any]] = {}
        recent_map: dict[int, dict[str, Any]] = {}
        tba_list: list[dict[str, Any]] = []
        seen_tba: set[int] = set()

        def build_release_obj(item: dict[str, Any], is_featured: bool = False) -> Optional[dict[str, Any]]:
            aid = int(item.get("appid") or 0)
            title = (item.get("name") or "").strip()
            if aid <= 0 or not title or _is_low_quality_title(title):
                return None

            assets = item.get("assets") or {}
            header_u = _build_asset_url(assets, prefer_vertical=False)
            poster_u = _build_asset_url(assets, prefer_vertical=True)
            if not header_u:
                return None

            rel = item.get("release") or {}
            ts = int(rel.get("steam_release_date") or 0)
            custom_msg = (rel.get("custom_release_date_message") or "").strip()
            is_coming_soon = bool(rel.get("is_coming_soon", False))

            date_iso = ""
            date_label = custom_msg or "Em breve"
            if 1_500_000_000 < ts < 2_000_000_000:
                dt_obj = datetime.fromtimestamp(ts)
                date_iso = dt_obj.strftime("%Y-%m-%d")
                date_label = dt_obj.strftime("%d/%m/%Y")

            basic = item.get("basic_info") or {}
            bpo = item.get("best_purchase_option") or {}
            rev = (item.get("reviews") or {}).get("summary_filtered") or {}
            rev_pct = rev.get("percent_positive")
            rev_count = int(rev.get("review_count") or 0)
            devs = [d.get("name", "") for d in (basic.get("developers") or []) if d.get("name")]

            return {
                "appid": aid,
                "title": title,
                "date_iso": date_iso,
                "date_label": date_label,
                "timestamp": ts if date_iso else 0,
                "is_coming_soon": is_coming_soon,
                "is_featured": is_featured,
                "price": bpo.get("formatted_final_price") or ("Em breve" if is_coming_soon else ""),
                "discount_pct": int(bpo.get("discount_pct") or 0),
                "header_url": header_u,
                "poster_url": poster_u or header_u,
                "developer": devs[0] if devs else "",
                "short_description": basic.get("short_description") or "",
                "review_percent": rev_pct if (rev_pct and rev_count >= 15) else None,
                "review_count": rev_count,
                "store_url": f"https://store.steampowered.com/app/{aid}/",
                "releases_url": f"https://www.releases.com/search?q={requests.utils.quote(title)}",
            }

        # A. PRÓXIMOS LANÇAMENTOS RELEVANTES: sort=20 (Popular Upcoming — ordenado por wishlists/hype!)
        # Garante grandes AAA + indies muito aguardados, eliminando shovelware/demos aleatórias.
        try:
            q_pop_upcoming = {
                "query_name": "th_pop_upcoming_curated",
                "context": {"language": "brazilian", "country_code": "BR"},
                "query": {
                    "start": 0,
                    "count": 80,
                    "sort": 20,
                    "filters": {
                        "coming_soon_only": True,
                        "type_filters": {"include_games": True},
                    },
                },
                "data_request": {
                    "include_assets": True,
                    "include_release": True,
                    "include_basic_info": True,
                },
            }
            r_up = self._http.get(
                f"{STEAM_API_BASE}/IStoreQueryService/Query/v1/",
                params={"input_json": json.dumps(q_pop_upcoming)},
                timeout=10,
            )
            if r_up.ok:
                for it in r_up.json().get("response", {}).get("store_items", []):
                    obj = build_release_obj(it)
                    if not obj:
                        continue
                    if obj["date_iso"] and obj["date_iso"] >= today_iso:
                        upcoming_map[obj["appid"]] = obj
                    elif obj["appid"] not in seen_tba:
                        seen_tba.add(obj["appid"])
                        tba_list.append(obj)
        except Exception:
            pass

        # B. LANÇAMENTOS RECENTES DE QUALIDADE:
        # Combina featuredcategories (new_releases + coming_soon curados pela Valve) + Top Sellers recentes
        featured_ids: list[int] = []
        try:
            r_feat = self._http.get(
                "https://store.steampowered.com/api/featuredcategories/",
                params={"cc": "br", "l": "brazilian"},
                timeout=8,
            )
            if r_feat.ok:
                fj = r_feat.json()
                for cat in ("new_releases", "coming_soon"):
                    for it in fj.get(cat, {}).get("items", []):
                        aid = int(it.get("id") or 0)
                        if aid > 0:
                            featured_ids.append(aid)
        except Exception:
            pass

        if featured_ids:
            try:
                batch_payload = {
                    "ids": [{"appid": aid} for aid in list(dict.fromkeys(featured_ids))[:30]],
                    "context": {"language": "brazilian", "country_code": "BR"},
                    "data_request": {
                        "include_assets": True,
                        "include_release": True,
                        "include_basic_info": True,
                        "include_reviews": True,
                    },
                }
                rb = self._http.get(
                    f"{STEAM_API_BASE}/IStoreBrowseService/GetItems/v1/",
                    params={"input_json": json.dumps(batch_payload)},
                    timeout=10,
                )
                if rb.ok:
                    for it in rb.json().get("response", {}).get("store_items", []):
                        obj = build_release_obj(it, is_featured=True)
                        if not obj or not obj["date_iso"]:
                            continue
                        if obj["is_coming_soon"] or obj["date_iso"] >= today_iso:
                            upcoming_map[obj["appid"]] = obj
                        else:
                            recent_map[obj["appid"]] = obj
            except Exception:
                pass

        # Complementa Recentes com jogos populares (sort=12 Top Sellers) lançados nos últimos 180 dias com boas análises
        try:
            q_recent_hits = {
                "query_name": "th_recent_quality_hits",
                "context": {"language": "brazilian", "country_code": "BR"},
                "query": {
                    "start": 0,
                    "count": 60,
                    "sort": 12,
                    "filters": {
                        "released_only": True,
                        "type_filters": {"include_games": True},
                    },
                },
                "data_request": {
                    "include_assets": True,
                    "include_release": True,
                    "include_basic_info": True,
                    "include_reviews": True,
                },
            }
            r_rec = self._http.get(
                f"{STEAM_API_BASE}/IStoreQueryService/Query/v1/",
                params={"input_json": json.dumps(q_recent_hits)},
                timeout=10,
            )
            if r_rec.ok:
                cutoff_ts = now_ts - (180 * 86400)
                for it in r_rec.json().get("response", {}).get("store_items", []):
                    obj = build_release_obj(it)
                    if not obj or not obj["date_iso"]:
                        continue
                    if obj["timestamp"] >= cutoff_ts and (obj["review_count"] >= 50 or obj["is_featured"]):
                        if obj["date_iso"] <= today_iso:
                            recent_map[obj["appid"]] = obj
        except Exception:
            pass

        weekdays_pt = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]
        months_pt = [
            "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
            "Jul", "Ago", "Set", "Out", "Nov", "Dez",
        ]

        def group_by_day(items: list[dict[str, Any]], reverse: bool = False) -> list[dict[str, Any]]:
            buckets: dict[str, list[dict[str, Any]]] = {}
            for g in items:
                buckets.setdefault(g["date_iso"], []).append(g)
            days: list[dict[str, Any]] = []
            for d_iso in sorted(buckets.keys(), reverse=reverse):
                dt_obj = datetime.strptime(d_iso, "%Y-%m-%d")
                days.append(
                    {
                        "date_iso": d_iso,
                        "day_number": dt_obj.strftime("%d"),
                        "month_short": months_pt[dt_obj.month - 1],
                        "year": dt_obj.year,
                        "weekday": weekdays_pt[dt_obj.weekday()],
                        "is_today": d_iso == today_iso,
                        "games": buckets[d_iso],
                    }
                )
            return days

        result = {
            "today_iso": today_iso,
            "upcoming_days": group_by_day(list(upcoming_map.values()), reverse=False)[:24],
            "recent_days": group_by_day(list(recent_map.values()), reverse=True)[:18],
            "tba_games": tba_list[:20],
        }
        self._releases_cache = (now, result)
        return result

    # ------------------------------------------------------------------
    # 3. PÁGINA COMPLETA DE JOGO DA LOJA STEAM (SCREENSHOTS, REVIEWS, ETC.)
    # ------------------------------------------------------------------

    def get_store_app_details(self, appid: int) -> Optional[dict[str, Any]]:
        now = time.time()
        cached = self._app_detail_cache.get(appid)
        if cached and (now - cached[0] < CACHE_TTL_SECONDS):
            return cached[1]

        try:
            r = self._http.get(
                "https://store.steampowered.com/api/appdetails",
                params={"appids": appid, "cc": "br", "l": "brazilian"},
                timeout=10,
            )
            if not r.ok:
                return None
            node = r.json().get(str(appid), {})
            if not node.get("success") or not node.get("data"):
                return None
            d = node["data"]
        except Exception:
            return None

        title = d.get("name") or f"Steam App {appid}"
        header_url = d.get("header_image") or ""
        background_url = d.get("background_raw") or d.get("background") or header_url
        poster_url = f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/library_600x900.jpg"

        # Preço em BRL
        po = d.get("price_overview") or {}
        is_free = bool(d.get("is_free", False))
        orig_c = int(po.get("initial") or 0)
        final_c = int(po.get("final") or 0)
        disc_pct = int(po.get("discount_percent") or 0)
        if is_free:
            final_fmt = "Grátis"
            orig_fmt = ""
        elif po:
            final_fmt = po.get("final_formatted") or _format_brl(final_c)
            orig_fmt = po.get("initial_formatted") or (_format_brl(orig_c) if disc_pct > 0 else "")
        else:
            final_fmt = ""
            orig_fmt = ""

        # Screenshots HD
        screenshots = [
            {
                "id": s.get("id"),
                "thumb": s.get("path_thumbnail") or "",
                "full": s.get("path_full") or s.get("path_thumbnail") or "",
            }
            for s in (d.get("screenshots") or [])[:12]
            if s.get("path_full") or s.get("path_thumbnail")
        ]

        # Trailers
        movies = []
        for m in (d.get("movies") or [])[:4]:
            mp4 = m.get("mp4") or {}
            movies.append(
                {
                    "id": m.get("id"),
                    "name": m.get("name") or "Trailer",
                    "thumbnail": m.get("thumbnail") or "",
                    "mp4_url": mp4.get("max") or mp4.get("480") or "",
                    "hls_url": m.get("hls_h264") or "",
                }
            )

        # Requisitos PC
        pc_req = d.get("pc_requirements") or {}
        if isinstance(pc_req, list):
            pc_req = {}
        min_req = _strip_html(pc_req.get("minimum", ""))
        rec_req = _strip_html(pc_req.get("recommended", ""))

        # Consultas paralelas: Cor dominante da capa + Avaliações (Recentes + Gerais) + Menor preço BR
        dominant_color = "#6366f1"
        recent_reviews: Optional[dict[str, Any]] = None
        overall_reviews: Optional[dict[str, Any]] = None
        low_brl: Optional[str] = None
        low_date: Optional[str] = None
        is_hist_low = False

        def fetch_color() -> str:
            img_u = header_url or background_url
            if not img_u:
                return "#6366f1"
            try:
                ir = self._http.get(img_u, timeout=6)
                if ir.ok and len(ir.content) > 1000:
                    with Image.open(BytesIO(ir.content)) as im:
                        return extract_dominant_color(im)
            except Exception:
                pass
            return "#6366f1"

        def fetch_reviews() -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
            rec_obj = None
            all_obj = None
            try:
                # Análises recentes (últimos 30 dias) na Steam Store API
                rr = self._http.get(
                    f"https://store.steampowered.com/appreviews/{appid}",
                    params={
                        "json": 1,
                        "filter": "recent",
                        "language": "all",
                        "purchase_type": "all",
                        "day_range": 30,
                        "num_per_page": 0,
                    },
                    headers={"Accept": "application/json", "Accept-Language": "pt-BR,pt;q=0.9"},
                    timeout=7,
                )
                if rr.ok and rr.text.strip().startswith("{"):
                    qs = rr.json().get("query_summary") or {}
                    tot = int(qs.get("total_reviews") or 0)
                    pos = int(qs.get("total_positive") or 0)
                    if tot > 0:
                        rec_obj = {
                            "percent": round((pos / tot) * 100),
                            "total": tot,
                            "label": qs.get("review_score_desc") or "",
                        }
            except Exception:
                pass

            try:
                # Avaliações gerais + fallback recente via IStoreBrowseService
                bp = {
                    "ids": [{"appid": appid}],
                    "context": {"language": "brazilian", "country_code": "BR"},
                    "data_request": {"include_reviews": True},
                }
                rb = self._http.get(
                    f"{STEAM_API_BASE}/IStoreBrowseService/GetItems/v1/",
                    params={"input_json": json.dumps(bp)},
                    timeout=7,
                )
                if rb.ok:
                    items = rb.json().get("response", {}).get("store_items", [])
                    if items:
                        rev_node = items[0].get("reviews") or {}
                        sf = rev_node.get("summary_filtered") or {}
                        tot = int(sf.get("review_count") or 0)
                        pct = sf.get("percent_positive")
                        if tot > 0 and pct is not None:
                            all_obj = {
                                "percent": int(pct),
                                "total": tot,
                                "label": sf.get("review_score_label") or "",
                            }
                        if rec_obj is None:
                            s_rec = rev_node.get("summary_recent") or {}
                            r_tot = int(s_rec.get("review_count") or 0)
                            r_pct = s_rec.get("percent_positive")
                            if r_tot > 0 and r_pct is not None:
                                rec_obj = {
                                    "percent": int(r_pct),
                                    "total": r_tot,
                                    "label": s_rec.get("review_score_label") or "",
                                }
            except Exception:
                pass

            return rec_obj, all_obj

        # Reaproveita o menor preço histórico BR já calculado no cache de Promoções (evita rate limit)
        cached_deal = next(
            (item for item in self._deals_cache[1] if item.get("appid") == appid),
            None,
        )

        with ThreadPoolExecutor(max_workers=3) as pool:
            f_col = pool.submit(fetch_color)
            f_rev = pool.submit(fetch_reviews)
            if cached_deal and cached_deal.get("historical_low_brl"):
                low_brl = cached_deal["historical_low_brl"]
                low_date = cached_deal.get("historical_low_date")
                is_hist_low = bool(cached_deal.get("is_historical_low", False))
            else:
                f_low = pool.submit(
                    self._compute_brl_historical_low, appid, orig_c, final_c
                )
                low_brl, low_date, is_hist_low = f_low.result()
            dominant_color = f_col.result()
            recent_reviews, overall_reviews = f_rev.result()

        mc = d.get("metacritic") or {}
        rel_info = d.get("release_date") or {}

        detail = {
            "appid": appid,
            "title": title,
            "short_description": _strip_html(d.get("short_description", "")),
            "about_the_game": _strip_html(d.get("about_the_game", ""))[:1800],
            "header_url": header_url,
            "poster_url": poster_url,
            "background_url": background_url,
            "dominant_color": dominant_color,
            "developers": d.get("developers") or [],
            "publishers": d.get("publishers") or [],
            "genres": [g.get("description", "") for g in (d.get("genres") or []) if g.get("description")],
            "categories": [c.get("description", "") for c in (d.get("categories") or []) if c.get("description")][:10],
            "release_date": rel_info.get("date") or "",
            "coming_soon": bool(rel_info.get("coming_soon", False)),
            "is_free": is_free,
            "original_price": orig_fmt,
            "final_price": final_fmt,
            "discount_pct": disc_pct,
            "historical_low_brl": low_brl,
            "historical_low_date": low_date,
            "is_historical_low": is_hist_low,
            "metacritic_score": mc.get("score"),
            "metacritic_url": mc.get("url") or "",
            "recent_reviews": recent_reviews,
            "overall_reviews": overall_reviews,
            "screenshots": screenshots,
            "movies": movies,
            "pc_requirements": {
                "minimum": min_req,
                "recommended": rec_req,
            },
            "store_url": f"https://store.steampowered.com/app/{appid}/",
            "steamdb_url": f"https://steamdb.info/app/{appid}/",
        }
        self._app_detail_cache[appid] = (now, detail)
        return detail

    # ------------------------------------------------------------------
    # 4. SINCRONIZAÇÃO OFICIAL DE WISHLIST DA STEAM (IWishlistService)
    # ------------------------------------------------------------------

    def steam_wishlist_add(self, appid: int, store_access_token: str) -> bool:
        if not store_access_token:
            return False
        try:
            resp = self._http.post(
                f"{STEAM_API_BASE}/IWishlistService/AddToWishlist/v1/",
                params={"access_token": store_access_token},
                data={"input_json": json.dumps({"appid": int(appid)})},
                timeout=8,
            )
            return resp.status_code == 200
        except Exception:
            return False

    def steam_wishlist_remove(self, appid: int, store_access_token: str) -> bool:
        if not store_access_token:
            return False
        try:
            resp = self._http.post(
                f"{STEAM_API_BASE}/IWishlistService/RemoveFromWishlist/v1/",
                params={"access_token": store_access_token},
                data={"input_json": json.dumps({"appid": int(appid)})},
                timeout=8,
            )
            return resp.status_code == 200
        except Exception:
            return False

    def fetch_steam_wishlist_items(
        self, steam_id64: str, access_token: str = ""
    ) -> list[dict[str, Any]]:
        """Importa os jogos da Lista de Desejos oficial da Steam via IWishlistService + GetItems."""
        if not steam_id64:
            return []
        params: dict[str, Any] = {"steamid": steam_id64}
        if access_token:
            params["access_token"] = access_token
        try:
            r = self._http.get(
                f"{STEAM_API_BASE}/IWishlistService/GetWishlist/v1/",
                params=params,
                timeout=10,
            )
            if not r.ok:
                return []
            raw_items = r.json().get("response", {}).get("items", [])
            appids = [int(it.get("appid")) for it in raw_items if it.get("appid")][:60]
            if not appids:
                return []

            batch = {
                "ids": [{"appid": aid} for aid in appids],
                "context": {"language": "brazilian", "country_code": "BR"},
                "data_request": {"include_assets": True, "include_basic_info": True},
            }
            rb = self._http.get(
                f"{STEAM_API_BASE}/IStoreBrowseService/GetItems/v1/",
                params={"input_json": json.dumps(batch)},
                timeout=10,
            )
            if not rb.ok:
                return []

            out: list[dict[str, Any]] = []
            for item in rb.json().get("response", {}).get("store_items", []):
                aid = int(item.get("appid") or 0)
                if aid <= 0:
                    continue
                assets = item.get("assets") or {}
                bpo = item.get("best_purchase_option") or {}
                disc = int(bpo.get("discount_pct") or 0)
                orig_c = int(bpo.get("original_price_in_cents") or 0)
                final_c = int(bpo.get("final_price_in_cents") or 0)
                out.append(
                    {
                        "appid": aid,
                        "title": item.get("name") or f"Steam App {aid}",
                        "header_url": _build_asset_url(assets, prefer_vertical=False),
                        "poster_url": _build_asset_url(assets, prefer_vertical=True),
                        "final_price": bpo.get("formatted_final_price") or (_format_brl(final_c) if final_c > 0 else ""),
                        "original_price": bpo.get("formatted_original_price") or (_format_brl(orig_c) if disc > 0 else ""),
                        "discount_pct": disc,
                    }
                )
            return out
        except Exception:
            return []

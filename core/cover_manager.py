"""
Gerenciador de capas de jogos com:
- Cópia instantânea do cache local do cliente Steam no Windows (librarycache)
- Download otimizado de capas novas da Steam (2024–2026+) e redimensionamento para 360x540
- Extração automática da cor dominante vibrante (HSV) para iluminar a página de cada jogo
- Fallback procedural minimalista quando um jogo manual não possui capa
"""

import colorsys
import hashlib
from io import BytesIO
from pathlib import Path
from typing import Optional

from PIL import Image, ImageDraw, ImageFilter, ImageFont
import requests

from core.database import COVERS_CACHE_DIR, PROFILE_MEDIA_DIR


PLATFORM_FALLBACK_HEX: dict[str, str] = {
    "Steam": "#3b82f6",
    "PS5": "#2563eb",
    "PS4": "#2563eb",
    "Xbox Series X|S": "#10b981",
    "Xbox One": "#10b981",
    "Nintendo Switch": "#f43f5e",
    "Retro / Emulador": "#a855f7",
}


def extract_dominant_color(pil_img: Image.Image) -> str:
    """
    Extrai uma cor dominante vibrante (#rrggbb) da arte da capa para criar
    o glow dinâmico e acentos personalizados da página do jogo.
    """
    small = pil_img.convert("RGB").resize((32, 32), Image.Resampling.BILINEAR)
    raw_pixels = (
        list(small.get_flattened_data())
        if hasattr(small, "get_flattened_data")
        else list(small.getdata())
    )
    buckets: dict[int, list[float]] = {}

    for r, g, b in raw_pixels:
        h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        # Ignora pixels quase pretos, brancos puros ou cinzas neutros
        if v < 0.16 or (v > 0.94 and s < 0.18) or s < 0.15:
            continue
        hue_bucket = int(h * 18) % 18
        weight = (s * 1.5) + (v * 0.5)
        if hue_bucket not in buckets:
            buckets[hue_bucket] = [0.0, 0.0, 0.0, 0.0]
        buckets[hue_bucket][0] += weight
        buckets[hue_bucket][1] += r * weight
        buckets[hue_bucket][2] += g * weight
        buckets[hue_bucket][3] += b * weight

    if not buckets:
        # Fallback caso a capa seja totalmente monocromática/preta e branca
        pixels = raw_pixels
        avg_r = sum(p[0] for p in pixels) // len(pixels)
        avg_g = sum(p[1] for p in pixels) // len(pixels)
        avg_b = sum(p[2] for p in pixels) // len(pixels)
        if max(avg_r, avg_g, avg_b) < 60:
            return "#6366f1"
        return f"#{avg_r:02x}{avg_g:02x}{avg_b:02x}"

    best_bucket = max(buckets.values(), key=lambda item: item[0])
    total_w = best_bucket[0]
    avg_r = best_bucket[1] / total_w
    avg_g = best_bucket[2] / total_w
    avg_b = best_bucket[3] / total_w

    # Normaliza brilho e saturação para ficar elegante em tema escuro
    h, s, v = colorsys.rgb_to_hsv(avg_r / 255.0, avg_g / 255.0, avg_b / 255.0)
    s = max(0.45, min(0.88, s * 1.12))
    v = max(0.58, min(0.92, v * 1.10))
    nr, ng, nb = colorsys.hsv_to_rgb(h, s, v)
    return f"#{int(nr * 255):02x}{int(ng * 255):02x}{int(nb * 255):02x}"


class CoverManager:
    """Gerencia o cache otimizado em disco e a extração de paleta das capas."""

    TARGET_W = 360
    TARGET_H = 540

    def __init__(self, cache_dir: Optional[Path] = None) -> None:
        self.cache_dir = Path(cache_dir) if cache_dir else COVERS_CACHE_DIR
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._http = requests.Session()
        self._http.headers.update({"User-Agent": "TrophyHub/2.0"})

    def extract_color_from_path(self, path_str: str, platform: str = "Steam") -> str:
        if path_str:
            p = Path(path_str)
            if p.exists():
                try:
                    with Image.open(p) as im:
                        return extract_dominant_color(im)
                except Exception:
                    pass
        return PLATFORM_FALLBACK_HEX.get(platform, "#6366f1")

    def import_local_cover(
        self, source_file: str, external_id: str
    ) -> tuple[str, str]:
        """Importa uma imagem local escolhida pelo usuário e retorna (caminho, cor_dominante)."""
        src = Path(source_file)
        if not src.exists():
            return "", "#6366f1"
        dest = self.cache_dir / f"manual_{external_id}.jpg"
        try:
            with Image.open(src) as raw:
                fitted = self._fit_poster(raw.convert("RGB"))
                color = extract_dominant_color(fitted)
                fitted.save(dest, format="JPEG", quality=88, optimize=True)
                return str(dest), color
        except Exception:
            return "", "#6366f1"

    def import_uploaded_bytes(
        self, data: bytes, external_id: str
    ) -> tuple[str, str]:
        """Salva bytes de upload de capa manual e retorna (caminho, cor_dominante)."""
        dest = self.cache_dir / f"manual_{external_id}.jpg"
        try:
            with Image.open(BytesIO(data)) as raw:
                fitted = self._fit_poster(raw.convert("RGB"))
                color = extract_dominant_color(fitted)
                fitted.save(dest, format="JPEG", quality=88, optimize=True)
                return str(dest), color
        except Exception:
            return "", "#6366f1"

    def save_profile_media(
        self, data: bytes, kind: str
    ) -> tuple[str, str]:
        """
        Salva avatar (360x360) ou banner (1600x560) do perfil customizado,
        retornando (nome_do_arquivo, cor_dominante_hex).
        """
        PROFILE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        stamp = hashlib.md5(data[:2048] + kind.encode("utf-8")).hexdigest()[:10]
        filename = f"{kind}_{stamp}.jpg"
        dest = PROFILE_MEDIA_DIR / filename

        with Image.open(BytesIO(data)) as raw:
            rgb = raw.convert("RGB")
            color = extract_dominant_color(rgb)
            if kind == "avatar":
                # Crop quadrado central
                sw, sh = rgb.size
                side = min(sw, sh)
                left = (sw - side) // 2
                top = (sh - side) // 2
                cropped = rgb.crop((left, top, left + side, top + side))
                out = cropped.resize((360, 360), Image.Resampling.LANCZOS)
            else:
                # Banner panorâmico 1600x560
                tw, th = 1600, 560
                sw, sh = rgb.size
                target_ratio = tw / th
                src_ratio = sw / max(1, sh)
                if src_ratio > target_ratio:
                    new_w = int(sh * target_ratio)
                    left = (sw - new_w) // 2
                    cropped = rgb.crop((left, 0, left + new_w, sh))
                else:
                    new_h = int(sw / target_ratio)
                    top = (sh - new_h) // 2
                    cropped = rgb.crop((0, top, sw, top + new_h))
                out = cropped.resize((tw, th), Image.Resampling.LANCZOS)

            out.save(dest, format="JPEG", quality=90, optimize=True)
            return filename, color

    def ensure_steam_cover(
        self,
        appid: str,
        preferred_url: str = "",
        title: str = "",
    ) -> tuple[str, str]:
        """
        Garante que a capa da Steam esteja salva e otimizada em disco e retorna
        (caminho_local, cor_dominante_hex).
        """
        dest = self.cache_dir / f"steam_{appid}.jpg"
        if dest.exists() and dest.stat().st_size > 1200:
            color = self.extract_color_from_path(str(dest), "Steam")
            return str(dest), color

        # 1. Tenta copiar direto do cache local do cliente Steam instalado no PC (0ms offline!)
        from connectors.steam_local import find_local_steam_cover

        local_steam_art = find_local_steam_cover(appid)
        if local_steam_art:
            try:
                with Image.open(local_steam_art) as raw:
                    fitted = self._fit_poster(raw.convert("RGB"))
                    color = extract_dominant_color(fitted)
                    fitted.save(dest, format="JPEG", quality=88, optimize=True)
                    return str(dest), color
            except Exception:
                pass

        # 2. Tenta baixar das URLs oficiais (incluindo URL com hash de jogos 2024–2026+)
        candidate_urls: list[str] = []
        if preferred_url:
            candidate_urls.append(preferred_url)
        candidate_urls.extend(
            [
                f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/library_600x900.jpg",
                f"https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_600x900.jpg",
                f"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg",
                f"https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/header.jpg",
            ]
        )

        seen: set[str] = set()
        for url in candidate_urls:
            if not url or url in seen:
                continue
            seen.add(url)
            try:
                resp = self._http.get(url, timeout=6)
                if resp.status_code == 200 and len(resp.content) > 1500:
                    with Image.open(BytesIO(resp.content)) as raw:
                        fitted = self._fit_poster(raw.convert("RGB"))
                        color = extract_dominant_color(fitted)
                        fitted.save(dest, format="JPEG", quality=88, optimize=True)
                        return str(dest), color
            except Exception:
                continue

        # 3. Fallback: consulta rápida ao appdetails público da loja caso ainda não achou
        try:
            meta_resp = self._http.get(
                "https://store.steampowered.com/api/appdetails",
                params={"appids": appid},
                timeout=6,
            )
            if meta_resp.status_code == 200:
                app_node = meta_resp.json().get(str(appid), {})
                header_img = app_node.get("data", {}).get("header_image", "")
                if header_img:
                    img_resp = self._http.get(header_img, timeout=6)
                    if img_resp.status_code == 200 and len(img_resp.content) > 1500:
                        with Image.open(BytesIO(img_resp.content)) as raw:
                            fitted = self._fit_poster(raw.convert("RGB"))
                            color = extract_dominant_color(fitted)
                            fitted.save(dest, format="JPEG", quality=88, optimize=True)
                            return str(dest), color
        except Exception:
            pass

        # 4. Último fallback: gera poster minimalista elegante em disco
        if title:
            gen_img, gen_color = self.generate_minimal_poster(title, "Steam")
            gen_img.save(dest, format="JPEG", quality=88, optimize=True)
            return str(dest), gen_color

        return "", "#3b82f6"

    def ensure_procedural_cover(
        self, external_id: str, title: str, platform: str
    ) -> tuple[str, str]:
        """Gera e salva um poster minimalista para jogos manuais sem capa enviada."""
        safe_id = "".join(ch for ch in external_id if ch.isalnum() or ch in "_-")
        dest = self.cache_dir / f"gen_{safe_id}.jpg"
        if dest.exists() and dest.stat().st_size > 1000:
            return str(dest), self.extract_color_from_path(str(dest), platform)

        img, color = self.generate_minimal_poster(title, platform)
        img.save(dest, format="JPEG", quality=90, optimize=True)
        return str(dest), color

    @classmethod
    def _fit_poster(cls, img: Image.Image) -> Image.Image:
        """Ajusta qualquer imagem (vertical 600x900 ou horizontal header 460x215) para 360x540."""
        tw, th = cls.TARGET_W, cls.TARGET_H
        sw, sh = img.size
        target_ratio = tw / th
        src_ratio = sw / max(1, sh)

        # Se for capa quadrada (PSN 512x512) ou banner horizontal (header 460x215),
        # preserva 100% da arte sem cortar nem esticar, preenchendo topo/base com blur da cor dominante
        if src_ratio > 0.92:
            bg = img.resize((tw, th), Image.Resampling.BICUBIC).filter(
                ImageFilter.GaussianBlur(radius=28)
            )
            dark = Image.new("RGB", (tw, th), (8, 9, 14))
            bg = Image.blend(bg, dark, 0.58)
            banner_h = int(tw / src_ratio)
            banner = img.resize((tw, max(1, banner_h)), Image.Resampling.LANCZOS)
            bg.paste(banner, (0, (th - banner_h) // 2))
            return bg

        if src_ratio > target_ratio:
            new_w = int(sh * target_ratio)
            left = (sw - new_w) // 2
            cropped = img.crop((left, 0, left + new_w, sh))
        else:
            new_h = int(sw / target_ratio)
            top = (sh - new_h) // 2
            cropped = img.crop((0, top, sw, top + new_h))

        return cropped.resize((tw, th), Image.Resampling.LANCZOS)

    @classmethod
    def generate_minimal_poster(
        cls, title: str, platform: str
    ) -> tuple[Image.Image, str]:
        """Gera um poster dark minimalista (estilo Arc/Zen) com cor determinística por jogo."""
        tw, th = cls.TARGET_W, cls.TARGET_H
        digest = hashlib.md5(f"{platform}:{title}".encode("utf-8")).digest()
        hue = (digest[0] / 255.0)
        r_f, g_f, b_f = colorsys.hsv_to_rgb(hue, 0.65, 0.78)
        accent_rgb = (int(r_f * 255), int(g_f * 255), int(b_f * 255))
        accent_hex = f"#{accent_rgb[0]:02x}{accent_rgb[1]:02x}{accent_rgb[2]:02x}"

        top_c = (
            max(14, accent_rgb[0] // 4),
            max(16, accent_rgb[1] // 4),
            max(24, accent_rgb[2] // 4),
        )
        bot_c = (11, 13, 20)

        img = Image.new("RGB", (tw, th), bot_c)
        draw = ImageDraw.Draw(img)

        for y in range(th):
            t = y / max(1, th - 1)
            rc = int(top_c[0] * (1 - t) + bot_c[0] * t)
            gc = int(top_c[1] * (1 - t) + bot_c[1] * t)
            bc = int(top_c[2] * (1 - t) + bot_c[2] * t)
            draw.line([(0, y), (tw, y)], fill=(rc, gc, bc))

        try:
            font_mono = ImageFont.truetype("segoeuib.ttf", 64)
            font_plat = ImageFont.truetype("segoeuib.ttf", 16)
        except OSError:
            font_mono = ImageFont.load_default()
            font_plat = ImageFont.load_default()

        words = [w for w in title.replace(":", " ").replace("-", " ").split() if w]
        initials = "".join(w[0].upper() for w in words[:2]) or "TH"

        bbox = draw.textbbox((0, 0), initials, font=font_mono)
        mw, mh = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text(
            ((tw - mw) // 2, (th - mh) // 2 - 20),
            initials,
            fill=accent_rgb,
            font=font_mono,
        )
        draw.text((22, 22), platform.upper(), fill=(160, 174, 198), font=font_plat)
        return img, accent_hex

    def ensure_remote_cover(
        self,
        cache_key: str,
        image_url: str,
        title: str,
        platform_label: str = "PS5",
    ) -> tuple[str, str]:
        """
        Baixa e otimiza uma capa remota (ex.: PlayStation Network) em cache local,
        extraindo a cor dominante vibrante para o Hero Full-Bleed.
        """
        safe_key = hashlib.md5(cache_key.encode("utf-8")).hexdigest()[:16]
        target = self.cache_dir / f"remote_{safe_key}.jpg"

        if target.exists() and target.stat().st_size > 1500:
            color = self.extract_color_from_path(str(target), platform_label)
            return str(target), color

        if image_url:
            try:
                resp = requests.get(
                    image_url,
                    timeout=10,
                    headers={"User-Agent": "TrophyHub/2.0"},
                )
                if resp.status_code == 200 and len(resp.content) > 1000:
                    img = Image.open(BytesIO(resp.content)).convert("RGB")
                    fitted = self._fit_poster(img)
                    fitted.save(target, format="JPEG", quality=88, optimize=True)
                    color = extract_dominant_color(fitted)
                    return str(target), color
            except Exception:
                pass

        return self.ensure_procedural_cover(cache_key, title, platform_label)

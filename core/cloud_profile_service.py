"""
Serviço de Perfis Sociais na Nuvem do TrophyHub (Supabase Auth + Postgres + Storage).
- 100% opcional: quem não criar conta continua usando o TrophyHub offline normalmente.
- Privacidade: apenas o cartão público do perfil (@username, nick, bio, avatar/banner,
  estatísticas e snapshots de favoritos/platinas/recentes) sobe para a nuvem.
  Tokens da Steam/PSN e anotações pessoais NUNCA saem do PC local.
"""

from datetime import datetime, timezone
import os
from pathlib import Path
import re
from typing import Any, Optional

import requests

from core.database import PROFILE_MEDIA_DIR, Database
from core.models import GameRecord


DEFAULT_SUPABASE_URL = os.environ.get(
    "TROPHYHUB_SUPABASE_URL", "https://fdjjpdjapubgwqqxzilp.supabase.co"
).rstrip("/")
DEFAULT_SUPABASE_KEY = os.environ.get(
    "TROPHYHUB_SUPABASE_KEY", "sb_publishable_30Pl1W0SsmQWHS1h_wl7Hg_MBX4a5UI"
)

_USERNAME_RE = re.compile(r"^[a-z0-9_]{3,24}$")


def normalize_username(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9_]", "", (raw or "").strip().lower().lstrip("@"))
    return cleaned[:24]


def _public_cover_for_game(g: GameRecord) -> str:
    """Retorna URL pública (CDN Steam/Sony) para que amigos vejam a capa sem depender de disco local."""
    if g.cover_url and g.cover_url.startswith("http"):
        return g.cover_url
    if g.source == "steam" and g.external_id.isdigit():
        return f"https://cdn.cloudflare.steamstatic.com/steam/apps/{g.external_id}/library_600x900_2x.jpg"
    return ""


def _game_to_public_card(g: GameRecord) -> dict[str, Any]:
    return {
        "title": g.title,
        "platform_label": g.platform_label,
        "source": g.source,
        "external_id": g.external_id,
        "playtime_hours": g.playtime_hours,
        "progress_pct": g.progress_pct,
        "is_platinum": g.is_platinum,
        "unlocked_achievements": g.unlocked_achievements,
        "total_achievements": g.total_achievements,
        "cover_url": _public_cover_for_game(g),
        "dominant_color": g.dominant_color or "#6366f1",
    }


class CloudProfileService:
    """Cliente leve HTTP para Supabase Auth, PostgREST e Storage."""

    def __init__(
        self,
        db: Database,
        supabase_url: str = DEFAULT_SUPABASE_URL,
        supabase_key: str = DEFAULT_SUPABASE_KEY,
    ) -> None:
        self.db = db
        self.url = supabase_url.rstrip("/")
        self.key = supabase_key
        self._http = requests.Session()

    def _headers(self, access_token: str = "") -> dict[str, str]:
        h = {
            "apikey": self.key,
            "Content-Type": "application/json",
        }
        if access_token:
            h["Authorization"] = f"Bearer {access_token}"
        return h

    def get_status(self) -> dict[str, Any]:
        uid = self.db.get_setting("cloud_user_id", "")
        username = self.db.get_setting("cloud_username", "")
        email = self.db.get_setting("cloud_email", "")
        is_public = self.db.get_setting("cloud_is_public", "1") != "0"
        last_pub = self.db.get_setting("cloud_last_published", "")
        return {
            "authenticated": bool(uid and self.db.get_setting("cloud_access_token", "")),
            "user_id": uid,
            "username": username,
            "email": email,
            "is_public": is_public,
            "last_published": last_pub,
        }

    def _save_session(
        self,
        user_id: str,
        email: str,
        access_token: str,
        refresh_token: str,
        username: str = "",
    ) -> None:
        self.db.set_setting("cloud_user_id", user_id)
        self.db.set_setting("cloud_email", email)
        self.db.set_setting("cloud_access_token", access_token)
        if refresh_token:
            self.db.set_setting("cloud_refresh_token", refresh_token)
        if username:
            self.db.set_setting("cloud_username", normalize_username(username))

    def logout(self) -> None:
        for k in (
            "cloud_user_id",
            "cloud_email",
            "cloud_username",
            "cloud_access_token",
            "cloud_refresh_token",
            "cloud_last_published",
        ):
            self.db.set_setting(k, "")

    def _refresh_access_token(self) -> str:
        refresh_token = self.db.get_setting("cloud_refresh_token", "")
        if not refresh_token:
            return ""
        try:
            resp = self._http.post(
                f"{self.url}/auth/v1/token?grant_type=refresh_token",
                headers=self._headers(),
                json={"refresh_token": refresh_token},
                timeout=12,
            )
            if resp.status_code == 200:
                data = resp.json()
                new_at = str(data.get("access_token") or "")
                new_rt = str(data.get("refresh_token") or "")
                if new_at:
                    self.db.set_setting("cloud_access_token", new_at)
                if new_rt:
                    self.db.set_setting("cloud_refresh_token", new_rt)
                return new_at
        except requests.RequestException:
            pass
        return ""

    def _get_valid_token(self) -> str:
        return self.db.get_setting("cloud_access_token", "")

    def _authed_request(
        self,
        method: str,
        path: str,
        *,
        params: Optional[dict[str, Any]] = None,
        json_body: Any = None,
        extra_headers: Optional[dict[str, str]] = None,
        raw_data: Optional[bytes] = None,
    ) -> requests.Response:
        token = self._get_valid_token()
        headers = self._headers(token)
        if extra_headers:
            headers.update(extra_headers)

        kwargs: dict[str, Any] = {
            "headers": headers,
            "params": params,
            "timeout": 15,
        }
        if raw_data is not None:
            kwargs["data"] = raw_data
        elif json_body is not None:
            kwargs["json"] = json_body

        resp = self._http.request(method, f"{self.url}{path}", **kwargs)
        if resp.status_code == 401:
            refreshed = self._refresh_access_token()
            if refreshed:
                headers["Authorization"] = f"Bearer {refreshed}"
                kwargs["headers"] = headers
                resp = self._http.request(method, f"{self.url}{path}", **kwargs)
        return resp

    # ------------------------------------------------------------------
    # Autenticação (Cadastro & Login)
    # ------------------------------------------------------------------

    def signup(
        self, email: str, password: str, username: str
    ) -> dict[str, Any]:
        clean_email = (email or "").strip().lower()
        clean_user = normalize_username(username)
        if not clean_email or "@" not in clean_email:
            return {"ok": False, "message": "Informe um e-mail válido."}
        if len(password or "") < 6:
            return {"ok": False, "message": "A senha precisa ter pelo menos 6 caracteres."}
        if not _USERNAME_RE.match(clean_user):
            return {
                "ok": False,
                "message": "O @username deve ter 3 a 24 caracteres (letras minúsculas, números ou _).",
            }

        # Verifica se o @username já está em uso antes de criar conta
        existing = self.get_public_profile(clean_user)
        if existing:
            return {
                "ok": False,
                "message": f"O username @{clean_user} já está em uso. Escolha outro.",
            }

        try:
            resp = self._http.post(
                f"{self.url}/auth/v1/signup",
                headers=self._headers(),
                json={
                    "email": clean_email,
                    "password": password,
                    "data": {"username": clean_user},
                },
                timeout=15,
            )
            data = resp.json() if resp.content else {}
            if resp.status_code >= 400:
                err_msg = (
                    data.get("msg")
                    or data.get("error_description")
                    or data.get("message")
                    or "Não foi possível criar a conta."
                )
                return {"ok": False, "message": str(err_msg)}

            access_token = str(data.get("access_token") or "")
            refresh_token = str(data.get("refresh_token") or "")
            user_obj = data.get("user") or data
            user_id = str(user_obj.get("id") or "")

            if access_token and user_id:
                self._save_session(
                    user_id=user_id,
                    email=clean_email,
                    access_token=access_token,
                    refresh_token=refresh_token,
                    username=clean_user,
                )
                pub = self.publish_profile(username_override=clean_user)
                return {
                    "ok": True,
                    "message": (
                        f"Conta @{clean_user} criada e perfil publicado na nuvem!"
                        if pub.get("ok")
                        else f"Conta @{clean_user} criada! ({pub.get('message', '')})"
                    ),
                    "status": self.get_status(),
                }

            # Caso o projeto exija confirmação de e-mail
            self.db.set_setting("cloud_username", clean_user)
            return {
                "ok": True,
                "needs_email_confirmation": True,
                "message": "Conta criada! Verifique seu e-mail para confirmar e depois clique em Entrar.",
                "status": self.get_status(),
            }
        except requests.RequestException as exc:
            return {"ok": False, "message": f"Erro de conexão com a nuvem: {exc}"}

    def login(self, email: str, password: str) -> dict[str, Any]:
        clean_email = (email or "").strip().lower()
        if not clean_email or not password:
            return {"ok": False, "message": "Informe e-mail e senha."}

        try:
            resp = self._http.post(
                f"{self.url}/auth/v1/token?grant_type=password",
                headers=self._headers(),
                json={"email": clean_email, "password": password},
                timeout=15,
            )
            data = resp.json() if resp.content else {}
            if resp.status_code >= 400:
                err_msg = (
                    data.get("error_description")
                    or data.get("msg")
                    or "E-mail ou senha incorretos."
                )
                return {"ok": False, "message": str(err_msg)}

            access_token = str(data.get("access_token") or "")
            refresh_token = str(data.get("refresh_token") or "")
            user_obj = data.get("user") or {}
            user_id = str(user_obj.get("id") or "")
            meta_user = normalize_username(
                str((user_obj.get("user_metadata") or {}).get("username") or "")
            )

            self._save_session(
                user_id=user_id,
                email=clean_email,
                access_token=access_token,
                refresh_token=refresh_token,
                username=meta_user,
            )

            # Tenta buscar username já salvo na tabela profiles
            existing_prof = self._fetch_own_profile_row(user_id)
            if existing_prof and existing_prof.get("username"):
                self.db.set_setting("cloud_username", str(existing_prof["username"]))
            elif not self.db.get_setting("cloud_username", ""):
                fallback_u = normalize_username(
                    self.db.get_profile().get("nickname", "") or clean_email.split("@")[0]
                )
                if len(fallback_u) < 3:
                    fallback_u = f"player_{user_id[:6]}"
                self.db.set_setting("cloud_username", fallback_u)

            self.publish_profile()
            st = self.get_status()
            return {
                "ok": True,
                "message": f"Conectado como @{st['username']}! Perfil sincronizado na nuvem.",
                "status": st,
            }
        except requests.RequestException as exc:
            return {"ok": False, "message": f"Erro de conexão com a nuvem: {exc}"}

    def _fetch_own_profile_row(self, user_id: str) -> Optional[dict[str, Any]]:
        try:
            resp = self._authed_request(
                "GET",
                "/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "*"},
            )
            if resp.status_code == 200:
                rows = resp.json()
                if rows:
                    return rows[0]
        except Exception:
            pass
        return None

    # ------------------------------------------------------------------
    # Upload de Avatar/Banner + Publicação do Perfil Público
    # ------------------------------------------------------------------

    def _upload_profile_image(
        self, user_id: str, filename: str, slot: str
    ) -> str:
        if not filename:
            return ""
        file_path = PROFILE_MEDIA_DIR / filename
        if not file_path.exists():
            return ""
        ext = file_path.suffix.lower() or ".jpg"
        content_type = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
        obj_path = f"{user_id}/{slot}{ext}"
        try:
            raw = file_path.read_bytes()
            resp = self._authed_request(
                "POST",
                f"/storage/v1/object/profile-media/{obj_path}",
                extra_headers={
                    "Content-Type": content_type,
                    "x-upsert": "true",
                },
                raw_data=raw,
            )
            if resp.status_code in (200, 201):
                bust = int(datetime.now(timezone.utc).timestamp())
                return f"{self.url}/storage/v1/object/public/profile-media/{obj_path}?v={bust}"
        except Exception:
            pass
        return ""

    def publish_profile(
        self,
        is_public: Optional[bool] = None,
        username_override: str = "",
    ) -> dict[str, Any]:
        st = self.get_status()
        if not st["authenticated"]:
            return {"ok": False, "message": "Entre na sua conta TrophyHub para publicar o perfil."}

        user_id = st["user_id"]
        username = normalize_username(username_override or st["username"])
        if not _USERNAME_RE.match(username):
            return {"ok": False, "message": "Username inválido para publicação."}

        if is_public is not None:
            self.db.set_setting("cloud_is_public", "1" if is_public else "0")
            effective_public = is_public
        else:
            effective_public = st["is_public"]

        local_prof = self.db.get_profile()
        games = [g for g in self.db.list_games() if not g.is_app]
        stats = self.db.get_dashboard_stats()

        # Upload opcional de avatar/banner locais para o Storage público
        avatar_file = self.db.get_setting("profile_avatar_file", "")
        banner_file = self.db.get_setting("profile_banner_file", "")
        avatar_cloud_url = self._upload_profile_image(user_id, avatar_file, "avatar")
        banner_cloud_url = self._upload_profile_image(user_id, banner_file, "banner")

        favorites = [_game_to_public_card(g) for g in games if g.is_favorite][:8]
        platinums = [_game_to_public_card(g) for g in games if g.is_platinum][:12]
        recents = [
            _game_to_public_card(g)
            for g in sorted(
                games,
                key=lambda x: (x.last_played_at or "", x.playtime_minutes),
                reverse=True,
            )[:10]
        ]

        payload = {
            "id": user_id,
            "username": username,
            "nickname": local_prof.get("nickname") or username,
            "title_badge": local_prof.get("title_badge") or "Caçador de Platinas",
            "bio": local_prof.get("bio") or "",
            "avatar_url": avatar_cloud_url,
            "banner_url": banner_cloud_url,
            "accent_color": local_prof.get("accent_color") or "#6366f1",
            "secondary_color": local_prof.get("secondary_color") or "#4f46e5",
            "is_public": effective_public,
            "total_games": int(stats.get("total_games", 0)),
            "total_hours": float(stats.get("total_hours", 0.0)),
            "platinum_count": int(stats.get("platinum_count", 0)),
            "unlocked_achievements": int(stats.get("unlocked_achievements", 0)),
            "total_achievements": int(stats.get("total_achievements", 0)),
            "favorite_games": favorites,
            "platinum_games": platinums,
            "recent_games": recents,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        try:
            resp = self._authed_request(
                "POST",
                "/rest/v1/profiles",
                params={"on_conflict": "id"},
                extra_headers={"Prefer": "resolution=merge-duplicates,return=representation"},
                json_body=payload,
            )
            if resp.status_code in (200, 201):
                stamp = datetime.now().strftime("%d/%m %H:%M")
                self.db.set_setting("cloud_last_published", stamp)
                self.db.set_setting("cloud_username", username)
                return {
                    "ok": True,
                    "message": "Perfil publicado na nuvem com sucesso!",
                    "status": self.get_status(),
                }
            return {
                "ok": False,
                "message": f"Erro ao publicar perfil ({resp.status_code}): {resp.text[:160]}",
            }
        except requests.RequestException as exc:
            return {"ok": False, "message": f"Falha de rede ao publicar perfil: {exc}"}

    # ------------------------------------------------------------------
    # Busca Pública de Perfis & Amigos
    # ------------------------------------------------------------------

    def search_profiles(self, query: str, limit: int = 20) -> list[dict[str, Any]]:
        q = (query or "").strip().lstrip("@")
        params: dict[str, Any] = {
            "select": "id,username,nickname,title_badge,avatar_url,accent_color,total_games,total_hours,platinum_count,unlocked_achievements,updated_at",
            "is_public": "eq.true",
            "order": "updated_at.desc",
            "limit": str(limit),
        }
        if q:
            safe = re.sub(r"[(),*]", "", q)
            params["or"] = f"(username.ilike.*{safe}*,nickname.ilike.*{safe}*)"

        try:
            resp = self._http.get(
                f"{self.url}/rest/v1/profiles",
                headers=self._headers(self._get_valid_token()),
                params=params,
                timeout=12,
            )
            if resp.status_code == 200:
                return resp.json() or []
        except requests.RequestException:
            pass
        return []

    def get_public_profile(self, username: str) -> Optional[dict[str, Any]]:
        clean = normalize_username(username)
        if not clean:
            return None
        try:
            resp = self._http.get(
                f"{self.url}/rest/v1/profiles",
                headers=self._headers(self._get_valid_token()),
                params={"username": f"eq.{clean}", "select": "*", "limit": "1"},
                timeout=12,
            )
            if resp.status_code == 200:
                rows = resp.json() or []
                return rows[0] if rows else None
        except requests.RequestException:
            pass
        return None

    def list_friends(self) -> list[dict[str, Any]]:
        st = self.get_status()
        if not st["authenticated"]:
            return []
        try:
            resp = self._authed_request(
                "GET",
                "/rest/v1/friendships",
                params={
                    "user_id": f"eq.{st['user_id']}",
                    "select": "friend_id,friend:profiles!friendships_friend_id_fkey(id,username,nickname,title_badge,avatar_url,accent_color,total_games,total_hours,platinum_count,unlocked_achievements)",
                    "order": "created_at.desc",
                },
            )
            if resp.status_code == 200:
                rows = resp.json() or []
                return [r["friend"] for r in rows if isinstance(r.get("friend"), dict)]
        except requests.RequestException:
            pass
        return []

    def follow_friend(self, friend_id: str) -> dict[str, Any]:
        st = self.get_status()
        if not st["authenticated"]:
            return {"ok": False, "message": "Entre na sua conta TrophyHub para seguir amigos."}
        if friend_id == st["user_id"]:
            return {"ok": False, "message": "Você não pode seguir a si mesmo."}
        try:
            resp = self._authed_request(
                "POST",
                "/rest/v1/friendships",
                extra_headers={"Prefer": "resolution=ignore-duplicates"},
                json_body={"user_id": st["user_id"], "friend_id": friend_id},
            )
            if resp.status_code in (200, 201, 204):
                return {"ok": True}
            return {"ok": False, "message": f"Erro ao seguir ({resp.status_code})."}
        except requests.RequestException as exc:
            return {"ok": False, "message": str(exc)}

    def unfollow_friend(self, friend_id: str) -> dict[str, Any]:
        st = self.get_status()
        if not st["authenticated"]:
            return {"ok": False, "message": "Não autenticado."}
        try:
            resp = self._authed_request(
                "DELETE",
                "/rest/v1/friendships",
                params={
                    "user_id": f"eq.{st['user_id']}",
                    "friend_id": f"eq.{friend_id}",
                },
            )
            return {"ok": resp.status_code in (200, 204)}
        except requests.RequestException as exc:
            return {"ok": False, "message": str(exc)}

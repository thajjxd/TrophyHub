"""
Detecção local e segura do cliente Steam instalado no Windows (Zero Login).
Lê apenas metadados públicos locais:
- Caminho da Steam via Registro do Windows (HKCU\\Software\\Valve\\Steam)
- Contas logadas localmente em config/loginusers.vdf (SteamID64 e PersonaName)
- Jogos instalados no disco em steamapps/libraryfolders.vdf + appmanifest_*.acf
- Capas verticais já em cache local em appcache/librarycache/
"""

from pathlib import Path
import re
import sys
from typing import Any, Optional

if sys.platform == "win32":
    import winreg


_KV_PATTERN = re.compile(r'"([^"]+)"\s*"([^"]*)"')
_SECTION_PATTERN = re.compile(r'^"([^"]+)"$')


def get_steam_install_path() -> Optional[Path]:
    """Localiza o diretório raiz do cliente Steam no Windows."""
    candidates: list[Path] = []

    if sys.platform == "win32":
        for root, subkey, val_name in [
            (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
        ]:
            try:
                with winreg.OpenKey(root, subkey) as key:
                    raw_path, _ = winreg.QueryValueEx(key, val_name)
                    if raw_path:
                        candidates.append(Path(str(raw_path)))
            except OSError:
                continue

    candidates.extend(
        [
            Path(r"C:\Program Files (x86)\Steam"),
            Path(r"C:\Program Files\Steam"),
            Path(r"D:\Steam"),
        ]
    )

    for path in candidates:
        try:
            if path.exists() and (path / "steamapps").exists():
                return path.resolve()
        except OSError:
            continue
    return None


def detect_local_steam_accounts() -> list[dict[str, Any]]:
    """
    Lê config/loginusers.vdf para identificar contas Steam presentes no PC,
    facilitando conexão com 1 clique sem precisar procurar o SteamID64.
    """
    steam_dir = get_steam_install_path()
    if not steam_dir:
        return []

    vdf_file = steam_dir / "config" / "loginusers.vdf"
    if not vdf_file.exists():
        return []

    try:
        content = vdf_file.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return []

    accounts: list[dict[str, Any]] = []
    current_id: Optional[str] = None
    current_props: dict[str, str] = {}
    brace_depth = 0

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//"):
            continue

        if line == "{":
            brace_depth += 1
            continue
        if line == "}":
            if brace_depth == 2 and current_id:
                accounts.append(
                    {
                        "steam_id64": current_id,
                        "account_name": current_props.get("AccountName", ""),
                        "persona_name": current_props.get("PersonaName", "Jogador Steam"),
                        "most_recent": current_props.get("MostRecent", "0") == "1",
                    }
                )
                current_id = None
                current_props = {}
            brace_depth = max(0, brace_depth - 1)
            continue

        if brace_depth == 1:
            m_sec = _SECTION_PATTERN.match(line)
            if m_sec and m_sec.group(1).isdigit() and len(m_sec.group(1)) == 17:
                current_id = m_sec.group(1)
                current_props = {}
        elif brace_depth == 2 and current_id:
            m_kv = _KV_PATTERN.search(line)
            if m_kv:
                current_props[m_kv.group(1)] = m_kv.group(2)

    accounts.sort(key=lambda a: a["most_recent"], reverse=True)
    return accounts


def detect_installed_steam_games() -> dict[str, str]:
    """
    Escaneia todas as pastas de biblioteca da Steam (libraryfolders.vdf)
    e retorna {appid: nome_do_jogo} para os jogos atualmente instalados no PC.
    """
    steam_dir = get_steam_install_path()
    if not steam_dir:
        return {}

    library_paths: list[Path] = [steam_dir / "steamapps"]
    lib_vdf = steam_dir / "steamapps" / "libraryfolders.vdf"
    if lib_vdf.exists():
        try:
            text = lib_vdf.read_text(encoding="utf-8", errors="ignore")
            for k, v in _KV_PATTERN.findall(text):
                if k.lower() == "path" and v:
                    unquoted = v.replace("\\\\", "\\")
                    candidate = Path(unquoted) / "steamapps"
                    if candidate.exists() and candidate not in library_paths:
                        library_paths.append(candidate)
        except OSError:
            pass

    installed: dict[str, str] = {}
    # Ignora redistribuíveis comuns (Steamworks Common Redistributables = 228980)
    ignored_appids = {"228980"}

    for steamapps in library_paths:
        try:
            for acf in steamapps.glob("appmanifest_*.acf"):
                try:
                    raw = acf.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue
                kv = dict(_KV_PATTERN.findall(raw))
                appid = kv.get("appid", "").strip()
                name = kv.get("name", "").strip()
                if appid and appid not in ignored_appids:
                    installed[appid] = name or f"Steam App {appid}"
        except OSError:
            continue

    return installed


def detect_installed_steam_game_dirs() -> dict[str, Path]:
    """
    Escaneia todas as bibliotecas Steam (libraryfolders.vdf + appmanifest_*.acf)
    e retorna {appid: Path_da_pasta_de_instalacao} para os jogos instalados no PC.
    """
    steam_dir = get_steam_install_path()
    if not steam_dir:
        return {}

    library_paths: list[Path] = [steam_dir / "steamapps"]
    lib_vdf = steam_dir / "steamapps" / "libraryfolders.vdf"
    if lib_vdf.exists():
        try:
            text = lib_vdf.read_text(encoding="utf-8", errors="ignore")
            for k, v in _KV_PATTERN.findall(text):
                if k.lower() == "path" and v:
                    unquoted = v.replace("\\\\", "\\")
                    candidate = Path(unquoted) / "steamapps"
                    if candidate.exists() and candidate not in library_paths:
                        library_paths.append(candidate)
        except OSError:
            pass

    dirs: dict[str, Path] = {}
    ignored_appids = {"228980"}

    for steamapps in library_paths:
        try:
            for acf in steamapps.glob("appmanifest_*.acf"):
                try:
                    raw = acf.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue
                kv = dict(_KV_PATTERN.findall(raw))
                appid = kv.get("appid", "").strip()
                installdir = kv.get("installdir", "").strip()
                if not appid or appid in ignored_appids or not installdir:
                    continue
                game_dir = steamapps / "common" / installdir
                try:
                    if game_dir.exists() and game_dir.is_dir():
                        dirs[appid] = game_dir.resolve()
                except OSError:
                    continue
        except OSError:
            continue

    return dirs


def find_local_steam_cover(appid: str) -> Optional[Path]:
    """
    Procura a arte vertical (600x900) do jogo no cache local do cliente Steam.
    Compatível tanto com o layout clássico (`{appid}_library_600x900.jpg`) quanto
    com o novo layout em subpastas com hash (`librarycache/{appid}/**/library_600x900.jpg`
    ou `library_capsule.jpg`) usado em jogos 2024–2026+.
    """
    steam_dir = get_steam_install_path()
    if not steam_dir:
        return None

    lib_cache = steam_dir / "appcache" / "librarycache"
    if not lib_cache.exists():
        return None

    # 1. Layout clássico
    for suffix in (
        f"{appid}_library_600x900.jpg",
        f"{appid}_library_600x900.png",
        f"{appid}_header.jpg",
    ):
        direct = lib_cache / suffix
        if direct.exists() and direct.stat().st_size > 1500:
            if "library_600x900" in suffix:
                return direct

    # 2. Novo layout Steam UI (subpasta appcache/librarycache/<appid>/<hash>/...)
    app_folder = lib_cache / str(appid)
    if app_folder.exists() and app_folder.is_dir():
        preferred_names = (
            "library_600x900.jpg",
            "library_600x900.png",
            "library_capsule.jpg",
            "library_capsule.png",
            "library_600x900_brazilian.jpg",
        )
        for name in preferred_names:
            for match in app_folder.rglob(name):
                try:
                    if match.stat().st_size > 1500:
                        return match
                except OSError:
                    continue

        # Fallback para header dentro da pasta caso não haja vertical
        for match in app_folder.rglob("header.jpg"):
            try:
                if match.stat().st_size > 1500:
                    return match
            except OSError:
                continue

    # 3. Fallback clássico de header
    classic_header = lib_cache / f"{appid}_header.jpg"
    if classic_header.exists() and classic_header.stat().st_size > 1500:
        return classic_header

    return None

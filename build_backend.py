"""
Script de empacotamento do backend Python do TrophyHub (PyInstaller) + geração do ícone .ico
+ cópia opcional do Intel PresentMon CLI para `desktop/resources/`.
"""

from pathlib import Path
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent
DESKTOP_DIR = ROOT / "desktop"
RESOURCES_DIR = DESKTOP_DIR / "resources"
BACKEND_OUT_DIR = RESOURCES_DIR / "backend"
TOOLS_OUT_DIR = RESOURCES_DIR / "tools"
ICON_PATH = DESKTOP_DIR / "build" / "icon.ico"


def generate_app_icon() -> None:
    """Gera o ícone oficial multi-resolução (.ico) do TrophyHub (estilo Obsidian / Console)."""
    ICON_PATH.parent.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Fundo arredondado obsidiana com borda sutil
    draw.rounded_rectangle(
        [16, 16, size - 16, size - 16],
        radius=110,
        fill=(10, 10, 15, 255),
        outline=(255, 255, 255, 38),
        width=8,
    )

    # Glow sutil superior
    draw.ellipse([96, 56, size - 96, 260], fill=(99, 102, 241, 45))

    # Silhueta minimalista de Troféu em branco puro de alto contraste
    white = (255, 255, 255, 255)
    # Taça
    draw.rounded_rectangle([156, 118, 356, 268], radius=48, fill=white)
    draw.rectangle([156, 118, 356, 185], fill=white)
    # Alças esquerda e direita
    draw.arc([94, 134, 186, 232], start=90, end=270, fill=white, width=22)
    draw.arc([326, 134, 418, 232], start=270, end=90, fill=white, width=22)
    # Haste
    draw.rectangle([232, 256, 280, 336], fill=white)
    # Base
    draw.rounded_rectangle([168, 324, 344, 372], radius=18, fill=white)
    draw.rounded_rectangle([140, 360, 372, 396], radius=14, fill=(226, 232, 240, 255))

    img.save(
        ICON_PATH,
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"[build_backend] Ícone gerado em: {ICON_PATH}")


def copy_presentmon_cli() -> None:
    """Copia o PresentMon CLI oficial (se presente no PC) para resources/tools/."""
    TOOLS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    candidates = [
        Path(r"C:\Program Files\Intel\PresentMon\PresentMonConsoleApplication\PresentMon-2.6.0-x64.exe"),
        *(sorted(Path(r"C:\Program Files\Intel\PresentMon\PresentMonConsoleApplication").glob("PresentMon*.exe"), reverse=True)
          if Path(r"C:\Program Files\Intel\PresentMon\PresentMonConsoleApplication").exists() else []),
    ]
    for src in candidates:
        if src.exists():
            dst = TOOLS_OUT_DIR / src.name
            shutil.copy2(src, dst)
            print(f"[build_backend] PresentMon CLI embutido: {dst.name}")
            return
    print("[build_backend] PresentMon CLI não encontrado para embutir (opcional).")


def build_pyinstaller_backend() -> None:
    """Empacota backend/server.py como binário standalone (--onedir) em desktop/resources/backend."""
    dist_tmp = ROOT / "build_dist_backend"
    work_tmp = ROOT / "build_work_backend"

    if BACKEND_OUT_DIR.exists():
        shutil.rmtree(BACKEND_OUT_DIR, ignore_errors=True)
    if dist_tmp.exists():
        shutil.rmtree(dist_tmp, ignore_errors=True)
    if work_tmp.exists():
        shutil.rmtree(work_tmp, ignore_errors=True)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--onedir",
        "--noconfirm",
        "--clean",
        "--noconsole",
        "--name",
        "trophyhub-backend",
        "--distpath",
        str(dist_tmp),
        "--workpath",
        str(work_tmp),
        "--specpath",
        str(work_tmp),
        "--collect-data",
        "pycountry",
        "--collect-all",
        "psnawp_api",
        "--hidden-import",
        "uvicorn.logging",
        "--hidden-import",
        "uvicorn.loops",
        "--hidden-import",
        "uvicorn.loops.auto",
        "--hidden-import",
        "uvicorn.protocols",
        "--hidden-import",
        "uvicorn.protocols.http",
        "--hidden-import",
        "uvicorn.protocols.http.auto",
        "--hidden-import",
        "uvicorn.protocols.websockets",
        "--hidden-import",
        "uvicorn.protocols.websockets.auto",
        "--hidden-import",
        "uvicorn.lifespan",
        "--hidden-import",
        "uvicorn.lifespan.on",
        "--hidden-import",
        "multipart",
        "--hidden-import",
        "python_multipart",
        str(ROOT / "backend" / "server.py"),
    ]
    print("[build_backend] Executando PyInstaller...")
    subprocess.run(cmd, cwd=str(ROOT), check=True)

    built_dir = dist_tmp / "trophyhub-backend"
    if not built_dir.exists():
        raise RuntimeError("PyInstaller não gerou o diretório trophyhub-backend.")

    BACKEND_OUT_DIR.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(built_dir), str(BACKEND_OUT_DIR))

    # Limpa temporários
    shutil.rmtree(dist_tmp, ignore_errors=True)
    shutil.rmtree(work_tmp, ignore_errors=True)
    print(f"[build_backend] Backend empacotado com sucesso em: {BACKEND_OUT_DIR}")


if __name__ == "__main__":
    generate_app_icon()
    copy_presentmon_cli()
    build_pyinstaller_backend()

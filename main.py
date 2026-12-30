"""
Ponto de entrada do TrophyHub v2 Desktop (Windows).
Inicia automaticamente o launcher desktop Electron (que sobe o backend Python FastAPI local).
"""

from pathlib import Path
import shutil
import subprocess
import sys


ROOT_DIR = Path(__file__).resolve().parent
DESKTOP_DIR = ROOT_DIR / "desktop"


def main() -> None:
    electron_cmd = DESKTOP_DIR / "node_modules" / ".bin" / "electron.cmd"
    dist_index = DESKTOP_DIR / "dist" / "index.html"
    npm_cmd = shutil.which("npm.cmd") or shutil.which("npm")

    if not dist_index.exists() and npm_cmd:
        print("Compilando interface React/Tailwind do TrophyHub...")
        subprocess.run([npm_cmd, "run", "build"], cwd=str(DESKTOP_DIR), check=True)

    if electron_cmd.exists():
        subprocess.run([str(electron_cmd), "."], cwd=str(DESKTOP_DIR), check=False)
    elif npm_cmd:
        subprocess.run([npm_cmd, "start"], cwd=str(DESKTOP_DIR), check=False)
    else:
        print(
            "Node.js / Electron não encontrados no PATH. Iniciando apenas servidor local FastAPI em http://127.0.0.1:18472..."
        )
        from backend.server import main as server_main

        server_main()


if __name__ == "__main__":
    main()

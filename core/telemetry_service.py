"""
Serviço de Telemetria de Desempenho 100% ANTI-CHEAT SAFE:
- ZERO injeção de DLL em jogos
- ZERO leitura de memória de processos de jogos
- ZERO drivers kernel de terceiros (sem WinRing0)

Fontes utilizadas:
1. `psutil`: CPU % e RAM usada (nativo do SO, idêntico ao Gerenciador de Tarefas).
2. Windows PDH (`pdh.dll` via ctypes): GPU 3D Utilization % e Dedicated VRAM MB
   para placas AMD Radeon, NVIDIA e Intel sem precisar de privilégios de Admin.
3. `nvidia-smi` (opcional apenas se a placa for NVIDIA): temperatura da GPU.
4. `Intel PresentMon` (opcional se `tools/PresentMon.exe` ou no PATH): FPS real,
   Frametime e 1% Low via Windows ETW (sem injeção de DLL).
"""

from collections import deque
import ctypes
from ctypes import wintypes
from datetime import datetime
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import time
from typing import Any, Callable, Optional

import psutil

from connectors.steam_local import detect_installed_steam_game_dirs
from core.database import BASE_DIR, Database
from core.hardware_detector import get_system_hardware


# Aplicativos utilitários da Steam que ficam abertos em segundo plano o dia todo
# e NÃO devem disparar gravação automática de sessão de jogo.
BACKGROUND_UTILITY_APPIDS = {
    "228980",  # Steamworks Common Redistributables
    "250820",  # SteamVR
    "388080",  # Borderless Gaming
    "431960",  # Wallpaper Engine
    "629520",  # Soundpad
    "993090",  # Lossless Scaling
    "3613770",  # ShaderGlass
}

# Executáveis auxiliares dentro de pastas de jogos que não representam o jogo principal
IGNORED_EXE_SUBSTRINGS = (
    "crashhandler",
    "crashreporter",
    "crashreportclient",
    "crashpad",
    "unitycrashhandler",
    "ue4prereq",
    "ueprereq",
    "epiconlineservices",
    "vcredist",
    "vc_redist",
    "dxsetup",
    "directx",
    "dotnet",
    "redist",
    "unins",
    "uninstall",
    "setup",
    "easyanticheat",
    "battleye",
    "beservice",
    "eaanticheat",
    "anticheat",
    "cefprocess",
    "cefsubprocess",
    "webview",
    "updater",
    "patcher",
    "modmanager",
    "configtool",
    "benchmark_helper",
)


def is_running_as_admin() -> bool:
    """Verifica se o processo atual está rodando com privilégios de Administrador no Windows."""
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def is_ignored_helper_exe(exe_name: str) -> bool:
    """Retorna True se o nome do executável for um processo auxiliar/crash/anticheat."""
    low = exe_name.strip().lower()
    if not low.endswith(".exe"):
        return True
    return any(tok in low for tok in IGNORED_EXE_SUBSTRINGS)


def compute_fps_metrics(frametimes_ms: list[float]) -> tuple[Optional[float], Optional[float], Optional[float]]:
    """
    Calcula (avg_fps, low_1_pct, avg_frametime_ms) a partir de uma lista de frametimes em ms.
    O 1% Low corresponde ao percentil 99 dos frametimes (os 1% de quadros mais lentos).
    """
    valid = [ft for ft in frametimes_ms if 0.5 <= ft <= 1000.0]
    if not valid:
        return None, None, None
    avg_ft = sum(valid) / len(valid)
    avg_fps = round(1000.0 / avg_ft, 1)

    sorted_ft = sorted(valid)
    p99_idx = min(len(sorted_ft) - 1, int(len(sorted_ft) * 0.99))
    p99_ft = sorted_ft[p99_idx]
    low_1 = round(1000.0 / p99_ft, 1) if p99_ft > 0 else avg_fps
    return avg_fps, low_1, round(avg_ft, 2)


class _WindowsPdhGpuReader:
    """
    Leitor leve de contadores nativos PDH do Windows (pdh.dll) para uso de GPU 3D
    e VRAM dedicada em placas AMD, NVIDIA e Intel sem spawning de processos.
    """

    PDH_FMT_DOUBLE = 0x00000200

    class _PDH_FMT_COUNTERVALUE(ctypes.Structure):
        _fields_ = [("CStatus", wintypes.DWORD), ("doubleValue", ctypes.c_double)]

    def __init__(self) -> None:
        self._ok = False
        self._query = wintypes.HANDLE()
        self._gpu_counter = wintypes.HANDLE()
        self._vram_counter = wintypes.HANDLE()

        if sys.platform != "win32":
            return
        try:
            self._pdh = ctypes.windll.pdh
            if self._pdh.PdhOpenQueryW(None, 0, ctypes.byref(self._query)) != 0:
                return
            self._pdh.PdhAddEnglishCounterW(
                self._query,
                r"\GPU Engine(*engtype_3D)\Utilization Percentage",
                0,
                ctypes.byref(self._gpu_counter),
            )
            self._pdh.PdhAddEnglishCounterW(
                self._query,
                r"\GPU Adapter Memory(*)\Dedicated Usage",
                0,
                ctypes.byref(self._vram_counter),
            )
            self._pdh.PdhCollectQueryData(self._query)
            self._ok = True
        except Exception:
            self._ok = False

    def read(self) -> tuple[float, float]:
        """Retorna (gpu_usage_pct, vram_used_mb)."""
        if not self._ok:
            return 0.0, 0.0
        try:
            if self._pdh.PdhCollectQueryData(self._query) != 0:
                return 0.0, 0.0

            gpu_val = self._read_wildcard_sum(self._gpu_counter)
            vram_bytes = self._read_wildcard_sum(self._vram_counter)
            gpu_pct = round(max(0.0, min(100.0, gpu_val)), 1)
            vram_mb = round(max(0.0, vram_bytes / (1024.0 * 1024.0)), 1)
            return gpu_pct, vram_mb
        except Exception:
            return 0.0, 0.0

    def _read_wildcard_sum(self, counter_handle: wintypes.HANDLE) -> float:
        """Soma todas as instâncias retornadas por um contador PDH com wildcard (*)."""
        buf_size = wintypes.DWORD(0)
        item_count = wintypes.DWORD(0)
        # Primeira chamada obtém o tamanho do buffer
        self._pdh.PdhGetFormattedCounterArrayW(
            counter_handle,
            self.PDH_FMT_DOUBLE,
            ctypes.byref(buf_size),
            ctypes.byref(item_count),
            None,
        )
        if buf_size.value == 0 or item_count.value == 0:
            return 0.0

        class _PDH_ITEM(ctypes.Structure):
            _fields_ = [
                ("szName", wintypes.LPWSTR),
                ("FmtValue", self._PDH_FMT_COUNTERVALUE),
            ]

        raw_buf = ctypes.create_string_buffer(buf_size.value)
        status = self._pdh.PdhGetFormattedCounterArrayW(
            counter_handle,
            self.PDH_FMT_DOUBLE,
            ctypes.byref(buf_size),
            ctypes.byref(item_count),
            raw_buf,
        )
        if status != 0:
            return 0.0

        items_ptr = ctypes.cast(raw_buf, ctypes.POINTER(_PDH_ITEM))
        total = 0.0
        for i in range(item_count.value):
            val = items_ptr[i].FmtValue.doubleValue
            if val == val and val > 0:  # ignora NaN
                total += val
        return total


def _is_gui_uiaccess_binary(path: Path) -> bool:
    """Detecta o PresentMon.exe GUI (uiAccess='true') que não aceita CLI fora de Program Files."""
    try:
        data = path.read_bytes()
        return b"uiAccess='true'" in data or b'uiAccess="true"' in data
    except OSError:
        return False


def find_presentmon_executable() -> Optional[Path]:
    """
    Localiza o binário CLI oficial do Intel PresentMon (PresentMon-*-x64.exe / PresentMonConsoleApplication).
    Ignora automaticamente o binário GUI (`uiAccess='true'`) que gera WinError 740.
    """
    candidates: list[Path] = []

    # 0. Pasta tools/ empacotada no instalador (resources/tools)
    env_tools = os.environ.get("TROPHYHUB_TOOLS_DIR", "").strip()
    if env_tools:
        et_path = Path(env_tools)
        if et_path.exists() and et_path.is_dir():
            candidates.extend(sorted(et_path.glob("PresentMon*.exe"), reverse=True))

    # 1. Instalação oficial do Intel PresentMon Console Application no Windows
    for pf in (
        Path(r"C:\Program Files\Intel\PresentMon\PresentMonConsoleApplication"),
        Path(r"C:\Program Files (x86)\Intel\PresentMon\PresentMonConsoleApplication"),
    ):
        if pf.exists() and pf.is_dir():
            candidates.extend(sorted(pf.glob("PresentMon*.exe"), reverse=True))

    # 2. Pasta tools/ do TrophyHub
    tools_dir = BASE_DIR / "tools"
    if tools_dir.exists() and tools_dir.is_dir():
        candidates.extend(sorted(tools_dir.glob("PresentMon*.exe"), reverse=True))

    # 3. PATH do sistema
    for name in ("PresentMon.exe", "PresentMon"):
        found = shutil.which(name)
        if found:
            candidates.append(Path(found))

    for c in candidates:
        if c.exists() and c.is_file() and not _is_gui_uiaccess_binary(c):
            return c
    return None


class TelemetryService:
    """Coleta métricas seguras em tempo real (1Hz) e grava sessões no SQLite."""

    def __init__(
        self,
        db: Database,
        on_session_stopped: Optional[Callable[[int], None]] = None,
    ) -> None:
        self.db = db
        self._on_session_stopped = on_session_stopped
        self._hw = get_system_hardware()
        self._pdh = _WindowsPdhGpuReader()
        self._lock = threading.Lock()

        self._enabled = True
        self._is_admin = is_running_as_admin()
        self._presentmon_path = find_presentmon_executable()
        self._presentmon_proc: Optional[subprocess.Popen[str]] = None
        self._presentmon_error: str = ""
        self._recent_frametimes: deque[float] = deque(maxlen=240)

        self._live: dict[str, Any] = {
            "enabled": True,
            "fps": None,
            "low_1_pct": None,
            "frametime_ms": None,
            "gpu_usage": 0.0,
            "gpu_temp": None,
            "cpu_usage": 0.0,
            "vram_used_mb": 0.0,
            "vram_total_mb": round(self._hw.get("vram_gb", 0.0) * 1024.0, 0),
            "ram_used_gb": 0.0,
            "ram_total_gb": self._hw.get("ram_gb", 0.0),
            "active_game_id": None,
            "active_game_title": "",
            "presentmon_available": self._presentmon_path is not None,
            "presentmon_needs_admin": False,
            "presentmon_error": "",
            "gpu_name": self._hw.get("gpu_name", ""),
            "cpu_name": self._hw.get("cpu_name", ""),
        }

        # Estado da sessão gravada atual
        self._session: Optional[dict[str, Any]] = None
        self._missed_game_checks: int = 0

        # Índice de diretórios e .exe dos jogos instalados (somente leitura)
        self._index_last_refresh: float = 0.0
        self._steam_dir_index: list[tuple[str, int, str]] = []
        self._exe_name_index: dict[str, tuple[int, str]] = {}

        psutil.cpu_percent(interval=None)
        threading.Thread(target=self._sample_loop, daemon=True).start()

    def set_enabled(self, enabled: bool) -> dict[str, Any]:
        with self._lock:
            self._enabled = enabled
            self._live["enabled"] = enabled
        if not enabled:
            self._stop_presentmon()
        return self.get_live_snapshot()

    def is_recording(self) -> bool:
        with self._lock:
            return self._session is not None

    def get_live_snapshot(self) -> dict[str, Any]:
        with self._lock:
            snap = dict(self._live)
            snap["recording"] = self._session is not None
            if self._session is not None:
                snap["recording_seconds"] = int(time.time() - self._session["start_ts"])
            else:
                snap["recording_seconds"] = 0
            return snap

    def start_session(
        self,
        game_id: int,
        game_title: str,
        preset_applied: str = "",
        auto_detected: bool = False,
        target_pid: Optional[int] = None,
    ) -> dict[str, Any]:
        """Inicia a gravação de telemetria para um jogo específico."""
        if self._session is not None:
            self.stop_session()

        with self._lock:
            self._recent_frametimes.clear()
            self._missed_game_checks = 0
            self._session = {
                "game_id": game_id,
                "game_title": game_title,
                "preset_applied": preset_applied,
                "auto_detected": auto_detected,
                "target_pid": target_pid,
                "started_at": datetime.now().isoformat(timespec="seconds"),
                "start_ts": time.time(),
                "frametimes": [],
                "gpu_usages": [],
                "gpu_temps": [],
                "cpu_usages": [],
                "vram_samples": [],
                "ram_samples": [],
                "timeline": [],
            }
            self._live["active_game_id"] = game_id
            self._live["active_game_title"] = game_title

        self._start_presentmon_if_available(target_pid=target_pid)
        return self.get_live_snapshot()

    def stop_session(self, min_duration_seconds: int = 0) -> Optional[dict[str, Any]]:
        """Finaliza a gravação atual e salva o resumo no SQLite."""
        self._stop_presentmon()
        with self._lock:
            sess = self._session
            self._session = None
            self._missed_game_checks = 0
            self._live["active_game_id"] = None
            self._live["active_game_title"] = ""

        if not sess:
            return None

        duration = max(1, int(time.time() - sess["start_ts"]))
        if min_duration_seconds > 0 and duration < min_duration_seconds:
            return None
        avg_fps, low_1, avg_ft = compute_fps_metrics(sess["frametimes"])
        gpu_u = sess["gpu_usages"]
        cpu_u = sess["cpu_usages"]
        gpu_t = sess["gpu_temps"]
        vram_s = sess["vram_samples"]
        ram_s = sess["ram_samples"]

        # Reduz timeline para no máximo 90 pontos leves
        raw_tl = sess["timeline"]
        if len(raw_tl) > 90:
            step = len(raw_tl) / 90.0
            timeline = [raw_tl[int(i * step)] for i in range(90)]
        else:
            timeline = raw_tl

        record = {
            "game_id": sess["game_id"],
            "started_at": sess["started_at"],
            "ended_at": datetime.now().isoformat(timespec="seconds"),
            "duration_seconds": duration,
            "avg_fps": avg_fps,
            "low_1_pct": low_1,
            "avg_frametime_ms": avg_ft,
            "avg_gpu_usage": round(sum(gpu_u) / len(gpu_u), 1) if gpu_u else None,
            "max_gpu_temp": round(max(gpu_t), 1) if gpu_t else None,
            "avg_cpu_usage": round(sum(cpu_u) / len(cpu_u), 1) if cpu_u else None,
            "peak_vram_mb": round(max(vram_s), 1) if vram_s else None,
            "peak_ram_mb": round(max(ram_s), 1) if ram_s else None,
            "preset_applied": sess["preset_applied"],
            "samples": timeline,
        }
        record["id"] = self.db.save_telemetry_session(record)
        if self._on_session_stopped is not None:
            gid = int(sess["game_id"])
            cb = self._on_session_stopped
            threading.Thread(
                target=self._safe_invoke_stopped_cb, args=(cb, gid), daemon=True
            ).start()
        return record

    @staticmethod
    def _safe_invoke_stopped_cb(cb: Callable[[int], None], game_id: int) -> None:
        try:
            cb(game_id)
        except Exception:
            pass

    def _read_nvidia_temp_optional(self) -> Optional[float]:
        if not self._hw.get("has_nvidia_smi"):
            return None
        try:
            res = subprocess.run(
                [
                    "nvidia-smi",
                    "--query-gpu=temperature.gpu",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=1.5,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                return float(res.stdout.strip().splitlines()[0])
        except Exception:
            pass
        return None

    def _start_presentmon_if_available(
        self, target_pid: Optional[int] = None
    ) -> None:
        self._presentmon_path = find_presentmon_executable()
        with self._lock:
            self._live["presentmon_available"] = self._presentmon_path is not None
            self._live["presentmon_needs_admin"] = False
        if not self._presentmon_path or not self._enabled:
            return
        self._stop_presentmon()
        try:
            # Flags oficiais do Intel PresentMon Console Application 2.x (2.0 – 2.6+)
            cmd = [
                str(self._presentmon_path),
                "--output_stdout",
                "--stop_existing_session",
                "--no_console_stats",
                "--v2_metrics",
            ]
            if target_pid:
                cmd.extend(["--process_id", str(target_pid)])

            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=1,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            self._presentmon_proc = proc
            with self._lock:
                self._live["presentmon_error"] = ""

            def reader() -> None:
                assert proc.stdout is not None
                ft_col = -1
                preferred_cols = (
                    "frametime",
                    "msframetime",
                    "msbetweenpresents",
                    "frametime_ms",
                    "msbetweendisplaychange",
                )
                for line in proc.stdout:
                    stripped = line.strip()
                    if not stripped or "," not in stripped:
                        continue
                    parts = [p.strip() for p in stripped.split(",")]
                    if ft_col < 0:
                        lower_parts = [p.lower() for p in parts]
                        for candidate in preferred_cols:
                            if candidate in lower_parts:
                                ft_col = lower_parts.index(candidate)
                                break
                        continue
                    if ft_col < len(parts):
                        try:
                            ft = float(parts[ft_col])
                            if 0.5 <= ft <= 1000.0:
                                with self._lock:
                                    self._recent_frametimes.append(ft)
                                    if (
                                        self._session is not None
                                        and len(self._session["frametimes"]) < 36000
                                    ):
                                        self._session["frametimes"].append(ft)
                        except ValueError:
                            continue

                # Se encerrou inesperadamente, captura stderr para diagnóstico
                try:
                    err_txt = (proc.stderr.read() if proc.stderr else "").strip()
                    if err_txt:
                        with self._lock:
                            self._live["presentmon_error"] = err_txt[:240]
                except Exception:
                    pass

            threading.Thread(target=reader, daemon=True).start()
        except Exception as exc:
            self._presentmon_error = str(exc)
            with self._lock:
                self._live["presentmon_error"] = str(exc)[:240]
            self._presentmon_proc = None

    def _stop_presentmon(self) -> None:
        proc = self._presentmon_proc
        self._presentmon_proc = None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass

    def _refresh_game_exe_index(self) -> None:
        """
        Indexa pastas de instalação e nomes de .exe dos jogos da biblioteca
        (somente leitura de diretórios no disco) para detecção automática segura.
        """
        now = time.time()
        if now - self._index_last_refresh < 120.0 and self._steam_dir_index:
            return
        self._index_last_refresh = now

        try:
            games = self.db.list_games()
            steam_dirs = detect_installed_steam_game_dirs()
        except Exception:
            return

        dir_index: list[tuple[str, int, str]] = []
        exe_index: dict[str, tuple[int, str]] = {}

        for g in games:
            if g.source == "steam" and g.external_id in steam_dirs:
                if g.external_id in BACKGROUND_UTILITY_APPIDS:
                    continue
                gdir = steam_dirs[g.external_id]
                norm_prefix = str(gdir).lower().rstrip("\\/") + os.sep
                dir_index.append((norm_prefix, g.id, g.title))

                # Indexa .exe até profundidade 5 (cobre jogos como Dying Light 2 em ph/work/bin/x64)
                try:
                    base_depth = len(gdir.parts)
                    for root, subdirs, files in os.walk(gdir):
                        depth = len(Path(root).parts) - base_depth
                        subdirs[:] = [
                            d
                            for d in subdirs
                            if d.lower()
                            not in {
                                "_commonredist",
                                "redist",
                                "easyanticheat",
                                "battleye",
                                "__pycache__",
                            }
                        ]
                        if depth >= 5:
                            subdirs.clear()
                        for fname in files:
                            if not fname.lower().endswith(".exe"):
                                continue
                            if is_ignored_helper_exe(fname):
                                continue
                            key = fname.lower()
                            if key not in exe_index:
                                exe_index[key] = (g.id, g.title)
                except OSError:
                    pass
            elif g.launch_target and g.launch_target.lower().endswith(".exe"):
                try:
                    exe_path = Path(g.launch_target)
                    if exe_path.exists():
                        exe_index[exe_path.name.lower()] = (g.id, g.title)
                except OSError:
                    pass

        self._steam_dir_index = dir_index
        self._exe_name_index = exe_index

    def _detect_running_library_game(self) -> Optional[tuple[int, str, int]]:
        """
        Verifica via psutil.process_iter (somente lista de processos do SO,
        sem ler memória nem injetar nada) se algum jogo da biblioteca está aberto.
        Retorna (game_id, game_title, pid) ou None.
        """
        self._refresh_game_exe_index()
        if not self._steam_dir_index and not self._exe_name_index:
            return None

        fallback_match: Optional[tuple[int, str, int]] = None

        for proc in psutil.process_iter(["pid", "name", "exe"]):
            try:
                info = proc.info
                pid = int(info.get("pid") or 0)
                pname = (info.get("name") or "").lower()
                if not pname or is_ignored_helper_exe(pname):
                    continue

                pexe = info.get("exe")
                if pexe:
                    pexe_low = pexe.lower()
                    for prefix, gid, gtitle in self._steam_dir_index:
                        if pexe_low.startswith(prefix):
                            return (gid, gtitle, pid)

                if fallback_match is None and pname in self._exe_name_index:
                    gid, gtitle = self._exe_name_index[pname]
                    fallback_match = (gid, gtitle, pid)
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
            except Exception:
                continue

        return fallback_match

    def _auto_manage_game_session(self) -> None:
        """
        Inicia gravação automaticamente quando um jogo da biblioteca abre
        e encerra/salva automaticamente quando o jogo fecha (com tolerância de ~6s).
        """
        running = self._detect_running_library_game()
        with self._lock:
            current_sess = self._session

        if current_sess is None:
            if running is not None:
                gid, gtitle, pid = running
                self.start_session(
                    gid,
                    gtitle,
                    preset_applied="",
                    auto_detected=True,
                    target_pid=pid,
                )
            return

        # Se a sessão atual foi detectada automaticamente, acompanha se o jogo ainda está aberto
        if current_sess.get("auto_detected"):
            if running is not None and running[0] == current_sess["game_id"]:
                self._missed_game_checks = 0
                # Se o PID mudou (ex.: launcher fechou e abriu o .exe principal), reanexa o PresentMon
                if running[2] and running[2] != current_sess.get("target_pid"):
                    with self._lock:
                        if self._session is not None:
                            self._session["target_pid"] = running[2]
                    self._start_presentmon_if_available(target_pid=running[2])
            else:
                self._missed_game_checks += 1
                # Aguarda 2 verificações seguidas (~6s) para evitar corte durante troca launcher -> jogo
                if self._missed_game_checks >= 2:
                    self.stop_session(min_duration_seconds=5)
                    # Se outro jogo abriu imediatamente, já inicia para o novo jogo
                    if running is not None:
                        self.start_session(
                            running[0],
                            running[1],
                            preset_applied="",
                            auto_detected=True,
                            target_pid=running[2],
                        )

    def _sample_loop(self) -> None:
        tick = 0
        while True:
            time.sleep(1.0)
            if not self._enabled:
                continue

            tick += 1
            if tick % 3 == 0:
                try:
                    self._auto_manage_game_session()
                except Exception:
                    pass

            try:
                cpu_pct = round(psutil.cpu_percent(interval=None), 1)
                vm = psutil.virtual_memory()
                ram_used_gb = round(vm.used / (1024.0**3), 2)
                ram_used_mb = round(vm.used / (1024.0**2), 1)
                gpu_pct, vram_mb = self._pdh.read()
                gpu_temp = self._read_nvidia_temp_optional()

                with self._lock:
                    fps, low_1, avg_ft = compute_fps_metrics(
                        list(self._recent_frametimes)
                    )
                    self._live.update(
                        {
                            "fps": fps,
                            "low_1_pct": low_1,
                            "frametime_ms": avg_ft,
                            "gpu_usage": gpu_pct,
                            "gpu_temp": gpu_temp,
                            "cpu_usage": cpu_pct,
                            "vram_used_mb": vram_mb,
                            "ram_used_gb": ram_used_gb,
                        }
                    )

                    if self._session is not None:
                        self._session["gpu_usages"].append(gpu_pct)
                        self._session["cpu_usages"].append(cpu_pct)
                        self._session["vram_samples"].append(vram_mb)
                        self._session["ram_samples"].append(ram_used_mb)
                        if gpu_temp is not None:
                            self._session["gpu_temps"].append(gpu_temp)
                        self._session["timeline"].append(
                            {
                                "t": int(time.time() - self._session["start_ts"]),
                                "fps": fps,
                                "gpu": gpu_pct,
                                "cpu": cpu_pct,
                                "vram": vram_mb,
                            }
                        )
            except Exception:
                continue

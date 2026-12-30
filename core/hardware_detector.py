"""
Detector nativo de hardware no Windows (100% seguro, zero drivers kernel).
Lê CPU, RAM, GPU e VRAM real 64-bit via Registro do Windows / WMI e classifica
automaticamente o PC em 'low', 'mid' ou 'high' para sugerir o preset otimizado.
"""

import os
import platform
import subprocess
import sys
from typing import Any

import psutil

if sys.platform == "win32":
    import winreg


_cached_hardware: dict[str, Any] | None = None


def _read_gpu_from_registry() -> tuple[str, float]:
    """
    Lê nome da GPU dedicada e VRAM real em GB (64-bit qwMemorySize) direto do
    Registro do Windows, evitando o limite de 4 GB do WMI AdapterRAM.
    """
    if sys.platform != "win32":
        return "GPU Desconhecida", 0.0

    best_name = ""
    best_vram_gb = 0.0
    base_key_path = r"SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"

    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base_key_path) as base_key:
            for i in range(16):
                try:
                    sub_name = winreg.EnumKey(base_key, i)
                except OSError:
                    break
                if not sub_name.isdigit():
                    continue
                try:
                    with winreg.OpenKey(base_key, sub_name) as sub_key:
                        try:
                            desc, _ = winreg.QueryValueEx(sub_key, "DriverDesc")
                        except OSError:
                            continue
                        name_str = str(desc).strip()
                        vram_bytes = 0
                        for val_name in (
                            "HardwareInformation.qwMemorySize",
                            "HardwareInformation.MemorySize",
                        ):
                            try:
                                raw_val, _ = winreg.QueryValueEx(sub_key, val_name)
                                if isinstance(raw_val, bytes):
                                    vram_bytes = int.from_bytes(raw_val, "little")
                                elif isinstance(raw_val, int):
                                    vram_bytes = raw_val
                                if vram_bytes > 0:
                                    break
                            except OSError:
                                continue

                        vram_gb = round(vram_bytes / (1024**3), 1) if vram_bytes > 0 else 0.0
                        # Prioriza GPU dedicada (maior VRAM, evitando Microsoft Basic / integrada)
                        if vram_gb > best_vram_gb or (not best_name and name_str):
                            best_name = name_str
                            best_vram_gb = vram_gb
                except OSError:
                    continue
    except OSError:
        pass

    return best_name or "GPU Windows", best_vram_gb


def _read_cpu_name() -> str:
    if sys.platform == "win32":
        try:
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "ProcessorNameString")
                if val:
                    return str(val).strip()
        except OSError:
            pass
    return platform.processor() or "CPU"


def _classify_tier(gpu_name: str, vram_gb: float, ram_gb: float, cores: int) -> tuple[str, str]:
    """Classifica o PC em 'low', 'mid' ou 'high' com justificativa amigável."""
    gpu_up = gpu_name.upper()

    high_markers = (
        "4090", "4080", "4070", "5090", "5080", "5070", "3090", "3080",
        "7900", "7800", "7700", "9070", "6950", "6900", "6800", "6750", "6700 XT",
    )
    mid_markers = (
        "4060", "3070", "3060", "2080", "2070", "2060", "5060",
        "7600", "6650", "6600", "5700", "B580", "A770", "A750",
    )

    if any(m in gpu_up for m in high_markers) or vram_gb >= 12.0:
        return "high", "Alto Desempenho (1440p / High Otimizado)"
    if any(m in gpu_up for m in mid_markers) or (vram_gb >= 7.5 and ram_gb >= 15):
        return "mid", "Intermediário (1080p/1440p Otimizado)"
    if cores >= 6 and ram_gb >= 15 and vram_gb >= 6.0:
        return "mid", "Intermediário (1080p Otimizado)"
    return "low", "Entrada / Foco Máximo em FPS (1080p Low-Mid)"


def _detect_gpu_vendor(gpu_name: str) -> str:
    up = gpu_name.upper()
    if "NVIDIA" in up or "GEFORCE" in up or "RTX" in up or "GTX" in up:
        return "NVIDIA"
    if "AMD" in up or "RADEON" in up:
        return "AMD"
    if "INTEL" in up or "ARC" in up:
        return "Intel"
    return "Outro"


def _has_nvidia_smi() -> bool:
    try:
        res = subprocess.run(
            ["nvidia-smi", "--version"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=2,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return res.returncode == 0
    except Exception:
        return False


def get_system_hardware(force_refresh: bool = False) -> dict[str, Any]:
    """Retorna especificações completas do PC + tier recomendado (com cache)."""
    global _cached_hardware
    if _cached_hardware is not None and not force_refresh:
        return _cached_hardware

    cpu_name = _read_cpu_name()
    cpu_cores = psutil.cpu_count(logical=False) or os.cpu_count() or 4
    cpu_threads = psutil.cpu_count(logical=True) or cpu_cores
    ram_gb = round(psutil.virtual_memory().total / (1024**3), 1)
    gpu_name, vram_gb = _read_gpu_from_registry()
    gpu_vendor = _detect_gpu_vendor(gpu_name)
    tier, tier_label = _classify_tier(gpu_name, vram_gb, ram_gb, cpu_cores)

    _cached_hardware = {
        "cpu_name": cpu_name,
        "cpu_cores": cpu_cores,
        "cpu_threads": cpu_threads,
        "ram_gb": ram_gb,
        "gpu_name": gpu_name,
        "gpu_vendor": gpu_vendor,
        "vram_gb": vram_gb,
        "recommended_tier": tier,
        "recommended_tier_label": tier_label,
        "has_nvidia_smi": gpu_vendor == "NVIDIA" and _has_nvidia_smi(),
    }
    return _cached_hardware

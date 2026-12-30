import React, { useEffect, useState } from 'react';
import { api } from './api';
import type { OverlayConfig, TelemetryLiveSnapshot } from './types';

const DEFAULT_CFG: OverlayConfig = {
  visible: true,
  position: 'top-left',
  opacity: 0.78,
  showFps: true,
  showGpu: true,
  showCpu: true,
  showVram: true,
  showRam: true,
};

export const OverlayApp: React.FC = () => {
  const [cfg, setCfg] = useState<OverlayConfig>(DEFAULT_CFG);
  const [live, setLive] = useState<TelemetryLiveSnapshot | null>(null);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    if (window.trophyhubDesktop?.overlayGetConfig) {
      void window.trophyhubDesktop.overlayGetConfig().then(setCfg);
    }
    const unsub = window.trophyhubDesktop?.onOverlayConfig?.(setCfg);

    const poll = async () => {
      try {
        const snap = await api.getTelemetryLive();
        setLive(snap);
      } catch {
        // ignore
      }
    };
    void poll();
    const id = window.setInterval(poll, 1000);
    return () => {
      window.clearInterval(id);
      if (unsub) unsub();
    };
  }, []);

  if (!live) return null;

  const vramGb = (live.vram_used_mb / 1024).toFixed(1);
  const bgStyle: React.CSSProperties = {
    backgroundColor: `rgba(8, 8, 12, ${Math.min(0.95, Math.max(0.35, cfg.opacity))})`,
    backdropFilter: 'blur(14px)',
    border: '1px solid rgba(255,255,255,0.1)',
  };

  if (cfg.position === 'top-bar') {
    return (
      <div className="flex h-screen w-screen items-center justify-center p-1 select-none">
        <div
          style={bgStyle}
          className="font-numeric flex items-center gap-4 rounded-full px-4 py-1.5 text-[11px] text-white shadow-lg"
        >
          {cfg.showFps && (
            <span className="flex items-center gap-1.5">
              <span className="text-slate-400">FPS</span>
              <strong className="text-emerald-300">{live.fps ?? '—'}</strong>
              {live.low_1_pct !== null && (
                <span className="text-slate-400">1% {live.low_1_pct}</span>
              )}
            </span>
          )}
          {cfg.showGpu && (
            <span>
              <span className="text-slate-400">GPU </span>
              <strong>{Math.round(live.gpu_usage)}%</strong>
              {live.gpu_temp !== null && (
                <span className="text-amber-300"> {Math.round(live.gpu_temp)}°C</span>
              )}
            </span>
          )}
          {cfg.showVram && (
            <span>
              <span className="text-slate-400">VRAM </span>
              <strong>{vramGb}G</strong>
            </span>
          )}
          {cfg.showCpu && (
            <span>
              <span className="text-slate-400">CPU </span>
              <strong>{Math.round(live.cpu_usage)}%</strong>
            </span>
          )}
          {cfg.showRam && (
            <span>
              <span className="text-slate-400">RAM </span>
              <strong>{live.ram_used_gb.toFixed(1)}G</strong>
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen p-1 select-none">
      <div
        style={bgStyle}
        className="font-numeric rounded-lg px-3.5 py-2.5 text-[11px] text-white shadow-2xl space-y-1.5"
      >
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span className="font-semibold tracking-wider text-white/80">TROPHYHUB</span>
          {live.recording && (
            <span className="flex items-center gap-1 text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              REC
            </span>
          )}
        </div>

        {cfg.showFps && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">FPS / 1% LOW</span>
            <span className="font-bold text-emerald-300">
              {live.fps ?? '—'} <span className="text-slate-400">/ {live.low_1_pct ?? '—'}</span>
            </span>
          </div>
        )}
        {cfg.showGpu && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">GPU</span>
            <span className="font-semibold text-white">
              {Math.round(live.gpu_usage)}%
              {live.gpu_temp !== null ? ` • ${Math.round(live.gpu_temp)}°C` : ''}
            </span>
          </div>
        )}
        {cfg.showVram && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">VRAM</span>
            <span className="font-semibold text-white">{vramGb} GB</span>
          </div>
        )}
        {cfg.showCpu && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">CPU</span>
            <span className="font-semibold text-white">{Math.round(live.cpu_usage)}%</span>
          </div>
        )}
        {cfg.showRam && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">RAM</span>
            <span className="font-semibold text-white">{live.ram_used_gb.toFixed(1)} GB</span>
          </div>
        )}
      </div>
    </div>
  );
};

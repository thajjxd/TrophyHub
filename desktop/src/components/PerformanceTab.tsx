import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Eye,
  EyeOff,
  History,
  Info,
  Loader2,
  Monitor,
  ShieldCheck,
  Sliders,
  Square,
} from 'lucide-react';
import type {
  Game,
  OverlayConfig,
  TelemetryLiveSnapshot,
  TelemetrySessionRecord,
} from '../types';
import { api } from '../api';

interface PerformanceTabProps {
  game: Game;
}

const OVERLAY_POSITIONS: { value: OverlayConfig['position']; label: string }[] = [
  { value: 'top-left', label: 'Topo Esq.' },
  { value: 'top-right', label: 'Topo Dir.' },
  { value: 'top-bar', label: 'Barra Topo' },
  { value: 'bottom-left', label: 'Inferior Esq.' },
];

function formatDuration(seconds: number): string {
  if (!seconds || seconds < 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatDatePt(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

const SessionSparkline: React.FC<{
  samples: TelemetrySessionRecord['samples'];
}> = ({ samples }) => {
  const { gpuPath, cpuPath, fpsPath, hasFps } = useMemo(() => {
    if (!samples || samples.length < 2) {
      return { gpuPath: '', cpuPath: '', fpsPath: '', hasFps: false };
    }
    const w = 480;
    const h = 84;
    const pad = 4;
    const n = samples.length;
    const stepX = (w - pad * 2) / Math.max(1, n - 1);

    const buildLine = (vals: (number | null)[], maxVal: number) => {
      const pts: string[] = [];
      vals.forEach((v, idx) => {
        if (v === null || Number.isNaN(v)) return;
        const x = pad + idx * stepX;
        const norm = Math.min(1, Math.max(0, v / maxVal));
        const y = h - pad - norm * (h - pad * 2);
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      });
      return pts.join(' ');
    };

    const fpsValues = samples.map((s) => s.fps);
    const validFps = fpsValues.filter((v): v is number => v !== null && v > 0);
    const maxFps = validFps.length > 0 ? Math.max(60, ...validFps) : 120;

    return {
      gpuPath: buildLine(
        samples.map((s) => s.gpu),
        100
      ),
      cpuPath: buildLine(
        samples.map((s) => s.cpu),
        100
      ),
      fpsPath: validFps.length >= 2 ? buildLine(fpsValues, maxFps) : '',
      hasFps: validFps.length >= 2,
    };
  }, [samples]);

  if (!samples || samples.length < 2) {
    return (
      <div className="flex h-20 items-center justify-center text-[11px] text-slate-500">
        Amostras insuficientes para o gráfico nesta sessão.
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <svg
        viewBox="0 0 480 84"
        className="h-20 w-full overflow-visible"
        preserveAspectRatio="none"
      >
        <line x1="0" y1="21" x2="480" y2="21" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        <line x1="0" y1="42" x2="480" y2="42" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        <line x1="0" y1="63" x2="480" y2="63" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        {cpuPath && (
          <path
            d={cpuPath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.5"
            strokeOpacity="0.8"
          />
        )}
        {gpuPath && (
          <path
            d={gpuPath}
            fill="none"
            stroke="#a855f7"
            strokeWidth="1.75"
            strokeOpacity="0.9"
          />
        )}
        {hasFps && fpsPath && (
          <path d={fpsPath} fill="none" stroke="#34d399" strokeWidth="2" />
        )}
      </svg>
      <div className="flex items-center gap-4 text-[10px] text-slate-400">
        {hasFps && (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 rounded-full bg-emerald-400" />
            FPS
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-3 rounded-full bg-purple-400" />
          GPU %
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-3 rounded-full bg-sky-400" />
          CPU %
        </span>
      </div>
    </div>
  );
};

export const PerformanceTab: React.FC<PerformanceTabProps> = ({ game }) => {
  const [sessions, setSessions] = useState<TelemetrySessionRecord[]>([]);
  const [live, setLive] = useState<TelemetryLiveSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [showOverlaySettings, setShowOverlaySettings] = useState(false);
  const [overlayCfg, setOverlayCfg] = useState<OverlayConfig | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const telRes = await api.getGameTelemetry(game.id);
      setSessions(telRes.sessions);
      setLive(telRes.live);
      if (telRes.sessions.length > 0) {
        setSelectedSessionId(telRes.sessions[0].id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os dados de telemetria.'
      );
    } finally {
      setLoading(false);
    }
  }, [game.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Poll live telemetry a cada 1.5s enquanto a aba estiver aberta
  const wasRecordingRef = useRef(false);
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const snap = await api.getTelemetryLive();
        if (!active) return;
        setLive(snap);
        if (wasRecordingRef.current && !snap.recording) {
          // Sessão encerrada automaticamente ao fechar o jogo -> atualiza histórico
          const telRes = await api.getGameTelemetry(game.id);
          if (active) {
            setSessions(telRes.sessions);
            if (telRes.sessions.length > 0) {
              setSelectedSessionId(telRes.sessions[0].id);
            }
          }
        }
        wasRecordingRef.current = snap.recording;
      } catch {
        // silencioso durante polling
      }
    };
    const timer = window.setInterval(poll, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [game.id]);

  // Carrega config do Overlay (se rodando dentro do Electron)
  useEffect(() => {
    const bridge = window.trophyhubDesktop;
    if (!bridge?.overlayGetConfig) return;
    void bridge.overlayGetConfig().then(setOverlayCfg);
    if (bridge.onOverlayConfig) {
      return bridge.onOverlayConfig((cfg) => setOverlayCfg(cfg));
    }
  }, []);

  const flashMessage = (msg: string) => {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg(null), 3500);
  };

  const handleToggleTelemetry = async () => {
    if (!live) return;
    const updated = await api.toggleTelemetry(!live.enabled);
    setLive(updated);
    flashMessage(
      updated.enabled
        ? 'Telemetria ativada (leitura nativa segura do Windows).'
        : 'Telemetria pausada (0% de leitura em segundo plano).'
    );
  };

  const handleStopSession = async () => {
    const res = await api.stopTelemetrySession();
    const telRes = await api.getGameTelemetry(game.id);
    setSessions(telRes.sessions);
    setLive(telRes.live);
    if (res.session) {
      setSelectedSessionId(res.session.id);
      flashMessage('Sessão de desempenho salva no histórico local.');
    }
  };

  const handleToggleOverlay = async () => {
    const bridge = window.trophyhubDesktop;
    if (!bridge?.overlayToggle) {
      flashMessage('O Overlay In-Game funciona no app Desktop (Electron) com Alt + O.');
      return;
    }
    const cfg = await bridge.overlayToggle();
    setOverlayCfg(cfg);
  };

  const handleUpdateOverlay = async (patch: Partial<OverlayConfig>) => {
    const bridge = window.trophyhubDesktop;
    if (!bridge?.overlayUpdateConfig) return;
    const cfg = await bridge.overlayUpdateConfig(patch);
    setOverlayCfg(cfg);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-white/70" />
      </div>
    );
  }

  if (errorMsg || !live) {
    return (
      <div className="console-glass rounded-xl p-6 text-center space-y-2">
        <p className="text-sm font-medium text-rose-300">
          {errorMsg || 'Dados de telemetria indisponíveis no momento.'}
        </p>
        <p className="text-xs text-slate-400">
          Se você acabou de atualizar o TrophyHub, reinicie o aplicativo para ativar a telemetria.
        </p>
      </div>
    );
  }

  const isRecordingThisGame = Boolean(live.recording && live.active_game_id === game.id);
  const activeSession =
    sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;

  return (
    <div className="space-y-8 pt-2">
      {/* Feedback Toast */}
      {actionMsg && (
        <div className="console-glass flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs text-emerald-300">
          <Check className="h-4 w-4 shrink-0" strokeWidth={2.4} />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* =================================================================
          TELEMETRIA SEGURA & OVERLAY IN-GAME
          ================================================================= */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-white">
                Telemetria de Desempenho & Overlay
              </h2>
              <span className="console-glass flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                <ShieldCheck className="h-3 w-3" strokeWidth={2.4} />
                100% Anti-Cheat Safe
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
              {live.gpu_name && (
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Monitor className="h-3.5 w-3.5 text-slate-400" />
                  {live.gpu_name}
                </span>
              )}
              {live.cpu_name && (
                <>
                  <span className="text-slate-600">•</span>
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <Cpu className="h-3.5 w-3.5 text-slate-400" />
                    {live.cpu_name}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRecordingThisGame ? (
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-1.5 text-xs font-semibold text-emerald-200">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  Gravando sessão ({formatDuration(live.recording_seconds || 0)})
                </span>
                <button
                  type="button"
                  onClick={() => void handleStopSession()}
                  title="Encerrar e salvar agora"
                  className="console-btn-secondary flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-rose-300 hover:text-rose-200"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Parar
                </button>
              </div>
            ) : live.recording && live.active_game_title ? (
              <span className="console-glass flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-slate-300">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                Gravando {live.active_game_title}
              </span>
            ) : (
              <span className="console-glass flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-slate-300">
                <span
                  className={`h-2 w-2 rounded-full ${
                    live.enabled ? 'bg-emerald-400/80' : 'bg-slate-500'
                  }`}
                />
                {live.enabled
                  ? 'Gravação automática ao abrir o jogo'
                  : 'Telemetria pausada'}
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleToggleOverlay()}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                overlayCfg?.visible
                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                  : 'console-btn-secondary'
              }`}
            >
              {overlayCfg?.visible ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              Overlay (Alt + O)
            </button>

            <button
              type="button"
              onClick={() => setShowOverlaySettings((v) => !v)}
              className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
            >
              <Sliders className="h-3.5 w-3.5" />
              Personalizar
            </button>

            <button
              type="button"
              onClick={() => void handleToggleTelemetry()}
              className="console-btn-secondary rounded-full px-3 py-1.5 text-xs"
            >
              {live.enabled ? 'Pausar Telemetria' : 'Reativar Telemetria'}
            </button>
          </div>
        </div>

        {/* Faixa de Métricas Ao Vivo */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-y border-white/[0.06] py-4">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">
              FPS / 1% Low
            </span>
            <div className="font-numeric mt-1 text-xl font-bold text-emerald-300">
              {live.fps !== null ? Math.round(live.fps) : '—'}
              {live.low_1_pct !== null && (
                <span className="ml-1.5 text-xs font-normal text-slate-400">
                  / {Math.round(live.low_1_pct)}
                </span>
              )}
            </div>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">GPU 3D</span>
            <div className="font-numeric mt-1 text-xl font-bold text-white">
              {Math.round(live.gpu_usage)}%
              {live.gpu_temp !== null && (
                <span className="ml-1.5 text-xs font-normal text-amber-300">
                  {Math.round(live.gpu_temp)}°C
                </span>
              )}
            </div>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">
              VRAM Dedicada
            </span>
            <div className="font-numeric mt-1 text-xl font-bold text-white">
              {(live.vram_used_mb / 1024).toFixed(1)}
              <span className="ml-1 text-xs font-normal text-slate-400">
                / {(live.vram_total_mb / 1024).toFixed(0)} GB
              </span>
            </div>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">CPU</span>
            <div className="font-numeric mt-1 text-xl font-bold text-white">
              {Math.round(live.cpu_usage)}%
            </div>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">RAM</span>
            <div className="font-numeric mt-1 text-xl font-bold text-white">
              {live.ram_used_gb.toFixed(1)}
              <span className="ml-1 text-xs font-normal text-slate-400">
                / {live.ram_total_gb.toFixed(0)} GB
              </span>
            </div>
          </div>
        </div>

        {/* Aviso sobre Intel PresentMon para FPS/1% Low */}
        {!live.presentmon_available ? (
          <div className="flex items-start gap-2.5 text-[11px] text-slate-400">
            <Info className="h-3.5 w-3.5 shrink-0 text-sky-400 mt-0.5" />
            <span>
              GPU, VRAM, CPU e RAM já estão ativos via contadores nativos do Windows (sem injeção
              de DLL, sem drivers de kernel e sem tocar em arquivos do jogo). Para medir{' '}
              <strong className="text-slate-200">FPS e 1% Low</strong> via Windows ETW, coloque o
              executável oficial <code className="text-slate-200">PresentMon.exe</code> da Intel na
              pasta <code className="text-slate-200">tools/</code> do TrophyHub.
            </span>
          </div>
        ) : live.presentmon_needs_admin ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-3.5 py-2.5 text-[11px] text-amber-200/90">
            <Info className="h-3.5 w-3.5 shrink-0 text-amber-300 mt-0.5" />
            <span>
              <strong className="text-amber-200">PresentMon.exe detectado!</strong> Como o Windows
              exige privilégio de Administrador para ler eventos ETW de FPS/1% Low, abra o{' '}
              <code className="text-white">start_trophyhub.bat</code> clicando com o botão direito →{' '}
              <strong className="text-white">Executar como administrador</strong> (GPU, VRAM, CPU e
              RAM já funcionam normalmente mesmo sem admin).
            </span>
          </div>
        ) : null}

        {/* Painel Expansível de Personalização do Overlay */}
        {showOverlaySettings && (
          <div className="console-glass rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                Personalizar Overlay In-Game (Alt + O)
              </h3>
              <span className="text-[11px] text-slate-400">
                Recomendado usar o jogo em Modo Janela sem Bordas (Borderless)
              </span>
            </div>

            {overlayCfg ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="space-y-2">
                  <span className="text-[11px] text-slate-400">Posição na tela</span>
                  <div className="flex flex-wrap gap-1.5">
                    {OVERLAY_POSITIONS.map((pos) => (
                      <button
                        key={pos.value}
                        type="button"
                        onClick={() => void handleUpdateOverlay({ position: pos.value })}
                        className={`rounded-md px-2.5 py-1 text-[11px] transition ${
                          overlayCfg.position === pos.value
                            ? 'bg-white text-[#060608] font-bold'
                            : 'bg-white/[0.06] text-slate-300 hover:text-white'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Opacidade do fundo</span>
                    <span className="font-numeric text-white">
                      {Math.round(overlayCfg.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={1}
                    step={0.05}
                    value={overlayCfg.opacity}
                    onChange={(e) =>
                      void handleUpdateOverlay({ opacity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-white"
                  />
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] text-slate-400">Métricas visíveis</span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['showFps', 'FPS'],
                        ['showGpu', 'GPU'],
                        ['showVram', 'VRAM'],
                        ['showCpu', 'CPU'],
                        ['showRam', 'RAM'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          void handleUpdateOverlay({
                            [key]: !overlayCfg[key],
                          } as Partial<OverlayConfig>)
                        }
                        className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                          overlayCfg[key]
                            ? 'bg-white text-[#060608] font-bold'
                            : 'bg-white/[0.06] text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Abra o TrophyHub pelo executável Desktop (Electron) para ativar e personalizar o
                Overlay flutuante.
              </p>
            )}
          </div>
        )}

        {/* Última Sessão & Histórico */}
        <div className="space-y-4 pt-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <History className="h-3.5 w-3.5" />
            Histórico de Sessões ({sessions.length})
          </div>

          {activeSession ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 console-glass rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Sessão de {formatDatePt(activeSession.started_at)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Duração:{' '}
                      <span className="font-numeric text-slate-200">
                        {formatDuration(activeSession.duration_seconds)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {activeSession.avg_fps !== null && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">FPS Médio</span>
                        <span className="font-numeric font-bold text-emerald-300">
                          {activeSession.avg_fps}
                        </span>
                      </div>
                    )}
                    {activeSession.low_1_pct !== null && (
                      <div>
                        <span className="text-[10px] text-slate-400 block">1% Low</span>
                        <span className="font-numeric font-bold text-amber-300">
                          {activeSession.low_1_pct}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-[10px] text-slate-400 block">GPU Média</span>
                      <span className="font-numeric font-bold text-white">
                        {activeSession.avg_gpu_usage ?? 0}%
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">CPU Média</span>
                      <span className="font-numeric font-bold text-white">
                        {activeSession.avg_cpu_usage ?? 0}%
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Pico VRAM</span>
                      <span className="font-numeric font-bold text-white">
                        {activeSession.peak_vram_mb
                          ? `${(activeSession.peak_vram_mb / 1024).toFixed(1)} GB`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <SessionSparkline samples={activeSession.samples} />
              </div>

              <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto pr-1">
                {sessions.map((s) => {
                  const selected = s.id === activeSession.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`w-full flex items-center justify-between py-2.5 px-2.5 rounded-md text-left transition ${
                        selected
                          ? 'bg-white/[0.08] text-white'
                          : 'text-slate-400 hover:bg-white/[0.03]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-medium text-slate-100">
                          {formatDatePt(s.started_at)}
                        </p>
                        <p className="font-numeric text-[10px] text-slate-400">
                          {formatDuration(s.duration_seconds)} • GPU {s.avg_gpu_usage ?? 0}% • CPU{' '}
                          {s.avg_cpu_usage ?? 0}%
                        </p>
                      </div>
                      {s.avg_fps !== null && (
                        <span className="font-numeric text-xs font-bold text-emerald-300">
                          {s.avg_fps} FPS
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Nenhuma sessão registrada para este jogo ainda. Basta{' '}
              <strong className="text-slate-300">abrir o jogo normalmente</strong> — o TrophyHub
              começa a gravar automaticamente e salva o resumo quando você fechar.
            </p>
          )}
        </div>
      </section>
    </div>
  );
};

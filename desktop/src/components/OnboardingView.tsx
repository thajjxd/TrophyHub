import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Gamepad2,
  KeyRound,
  Loader2,
  QrCode,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import type { CloudStatus, PsnConnectionInfo, SteamConnectionInfo } from '../types';
import { api, openExternalUrl } from '../api';

interface OnboardingViewProps {
  cloud?: CloudStatus;
  steam: SteamConnectionInfo;
  psn?: PsnConnectionInfo;
  onRefreshBootstrap: () => Promise<void>;
  onFinish: () => void;
}

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  cloud,
  steam,
  psn,
  onRefreshBootstrap,
  onFinish,
}) => {
  const [step, setStep] = useState<'account' | 'platforms'>(
    cloud?.authenticated ? 'platforms' : 'account'
  );

  // Passo 1: Conta TrophyHub (Supabase)
  const [authTab, setAuthTab] = useState<'signup' | 'login'>('signup');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ text: string; ok: boolean } | null>(null);

  // Passo 2: Conexão Steam / PlayStation
  const [steamBusy, setSteamBusy] = useState(false);
  const [psnBusy, setPsnBusy] = useState(false);
  const [psnNpsso, setPsnNpsso] = useState('');
  const [showPsnNpsso, setShowPsnNpsso] = useState(false);
  const [platMsg, setPlatMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const steamConnected = Boolean(steam.steam_id64);
  const psnConnected = Boolean(psn?.connected);

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      const res =
        authTab === 'signup'
          ? await api.cloudSignup(email, password, username)
          : await api.cloudLogin(email, password);
      setAuthMsg({ text: res.message, ok: res.ok });
      const needsConfirm =
        'needs_email_confirmation' in res && Boolean(res.needs_email_confirmation);
      if (res.ok && !needsConfirm) {
        await onRefreshBootstrap();
        setStep('platforms');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConnectSteam = async () => {
    if (!window.trophyhubDesktop?.steamLoginPopup) {
      setPlatMsg({
        text: 'Use o app Desktop para o login 1-clique com QR Code da Steam.',
        ok: false,
      });
      return;
    }
    setSteamBusy(true);
    setPlatMsg(null);
    try {
      const res = await window.trophyhubDesktop.steamLoginPopup();
      if (res.ok) {
        setPlatMsg({
          text: `Steam conectada${res.persona_name ? ` (${res.persona_name})` : ''}! Sincronizando biblioteca em segundo plano...`,
          ok: true,
        });
        await onRefreshBootstrap();
      }
    } finally {
      setSteamBusy(false);
    }
  };

  const handleConnectPsnPopup = async () => {
    if (!window.trophyhubDesktop?.psnLoginPopup) {
      setShowPsnNpsso(true);
      return;
    }
    setPsnBusy(true);
    setPlatMsg(null);
    try {
      const res = await window.trophyhubDesktop.psnLoginPopup();
      if (res.ok) {
        setPlatMsg({
          text: `PlayStation conectada${res.online_id ? ` (${res.online_id})` : ''}! Sincronizando jogos e troféus...`,
          ok: true,
        });
        await onRefreshBootstrap();
      } else if (!res.cancelled && res.message) {
        setPlatMsg({ text: res.message, ok: false });
      }
    } finally {
      setPsnBusy(false);
    }
  };

  const handleConnectPsnNpsso = async (e: React.FormEvent) => {
    e.preventDefault();
    let token = psnNpsso.trim();
    if (!token) return;
    try {
      if (token.startsWith('{')) {
        const parsed = JSON.parse(token);
        if (parsed?.npsso) token = String(parsed.npsso).trim();
      }
    } catch {
      // usa string direta
    }
    setPsnBusy(true);
    setPlatMsg(null);
    try {
      let dpapiSaved = false;
      if (window.trophyhubDesktop?.savePsnSession) {
        const enc = await window.trophyhubDesktop.savePsnSession({
          npsso: token,
          auth_mode: 'npsso',
        });
        dpapiSaved = Boolean(enc?.saved);
      }
      const res = await api.connectPsn({
        npsso: token,
        auth_mode: 'npsso',
        auto_sync: true,
        persist_npsso_in_db: !dpapiSaved,
      });
      setPlatMsg({ text: res.message, ok: res.valid });
      if (res.valid) {
        if (dpapiSaved && res.online_id && window.trophyhubDesktop?.savePsnSession) {
          await window.trophyhubDesktop.savePsnSession({
            npsso: token,
            online_id: res.online_id,
            auth_mode: 'npsso',
          });
        }
        setPsnNpsso('');
        setShowPsnNpsso(false);
        await onRefreshBootstrap();
      } else if (dpapiSaved && window.trophyhubDesktop?.clearPsnSession) {
        await window.trophyhubDesktop.clearPsnSession();
      }
    } finally {
      setPsnBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-screen items-center justify-center overflow-hidden bg-[#060608] px-6 py-12 text-slate-100">
      {/* Ambient Glow cinematográfico */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 55% at 50% 15%, rgba(99,102,241,0.22) 0%, transparent 65%), radial-gradient(ellipse 50% 45% at 80% 80%, rgba(14,165,233,0.14) 0%, transparent 60%)',
        }}
      />

      <div className="relative z-10 w-full max-w-lg space-y-6">
        {/* Marca + Indicador de Passos */}
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#060608] shadow-[0_12px_40px_rgba(255,255,255,0.18)]">
            <Trophy className="h-7 w-7" strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-[-0.025em] text-white">
              TrophyHub
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {step === 'account'
                ? 'Passo 1 de 2 — Crie sua conta para ter seu perfil @username e seguir amigos'
                : 'Passo 2 de 2 — Conecte sua Steam e/ou PlayStation para puxar seus jogos'}
            </p>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            <span
              className={`h-1.5 w-10 rounded-full transition ${
                step === 'account' ? 'bg-white' : 'bg-emerald-400'
              }`}
            />
            <span
              className={`h-1.5 w-10 rounded-full transition ${
                step === 'platforms' ? 'bg-white' : 'bg-white/15'
              }`}
            />
          </div>
        </div>

        {/* PASSO 1: CRIAR CONTA / ENTRAR NO TROPHYHUB */}
        {step === 'account' ? (
          <div className="console-glass rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex gap-1.5 rounded-xl bg-white/[0.05] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setAuthMsg(null);
                }}
                className={`flex-1 rounded-lg py-2 text-xs transition ${
                  authTab === 'signup'
                    ? 'bg-white text-[#060608] font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Criar Conta
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthMsg(null);
                }}
                className={`flex-1 rounded-lg py-2 text-xs transition ${
                  authTab === 'login'
                    ? 'bg-white text-[#060608] font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Já tenho conta
              </button>
            </div>

            <form onSubmit={handleAccountSubmit} className="space-y-3.5">
              {authTab === 'signup' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Escolha seu @username (como seus amigos vão te achar)
                  </label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ex: seu_nick"
                    required
                    className="font-numeric w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-white/40"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">E-mail</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@email.com"
                  required
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-white/40"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Senha</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  required
                  minLength={6}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-white/40"
                />
              </div>

              {authMsg && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    authMsg.ok
                      ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
                  }`}
                >
                  {authMsg.text}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="console-btn-primary w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs disabled:opacity-50"
              >
                {authBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {authTab === 'signup' ? 'Criar Conta e Continuar' : 'Entrar e Continuar'}
              </button>
            </form>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Tokens Steam/PSN ficam só no seu PC
              </span>
              <button
                type="button"
                onClick={() => setStep('platforms')}
                className="text-slate-400 hover:text-white underline underline-offset-2 transition"
              >
                Usar offline por enquanto
              </button>
            </div>
          </div>
        ) : (
          /* PASSO 2: CONECTAR STEAM E PLAYSTATION */
          <div className="console-glass rounded-2xl p-6 space-y-5 shadow-2xl">
            {cloud?.authenticated && (
              <div className="flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-3.5 py-2 text-xs text-emerald-200">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Conta TrophyHub conectada: <strong className="font-numeric">@{cloud.username}</strong>
                </span>
              </div>
            )}

            {platMsg && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  platMsg.ok
                    ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
                }`}
              >
                {platMsg.text}
              </div>
            )}

            {/* Steam */}
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-4 flex items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-sm font-bold text-white flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-indigo-300" />
                  Steam
                  {steamConnected && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                      Conectada
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-400">
                  Login oficial 1-clique via QR Code do celular ou senha Valve.
                </p>
              </div>
              <button
                type="button"
                disabled={steamBusy}
                onClick={() => void handleConnectSteam()}
                className="console-btn-primary shrink-0 rounded-full px-4 py-2 text-xs disabled:opacity-50"
              >
                {steamBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : steamConnected ? (
                  'Reconectar'
                ) : (
                  'Conectar Steam'
                )}
              </button>
            </div>

            {/* PlayStation Network */}
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-bold text-white flex items-center gap-2">
                    <Gamepad2 className="h-4 w-4 text-sky-400" />
                    PlayStation Network
                    {psnConnected && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                        Conectada
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Jogos PS5/PS4/PS3, horas jogadas, troféus e banners 4K oficiais.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={psnBusy}
                    onClick={() => void handleConnectPsnPopup()}
                    className="console-btn-secondary rounded-full px-3.5 py-2 text-xs disabled:opacity-50"
                  >
                    {psnBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Janela Sony'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPsnNpsso((v) => !v)}
                    className="console-btn-secondary rounded-full px-3 py-2 text-xs"
                    title="Colar código NPSSO sem digitar senha"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {showPsnNpsso && (
                <form onSubmit={handleConnectPsnNpsso} className="space-y-2 border-t border-white/[0.06] pt-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Cole o código NPSSO do navegador:</span>
                    <button
                      type="button"
                      onClick={() =>
                        void openExternalUrl('https://ca.account.sony.com/api/v1/ssocookie')
                      }
                      className="flex items-center gap-1 text-sky-300 hover:underline"
                    >
                      Abrir link NPSSO <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={psnNpsso}
                      onChange={(e) => setPsnNpsso(e.target.value)}
                      placeholder='Código de 64 caracteres ou {"npsso":"..."}'
                      className="flex-1 rounded-lg bg-black/40 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={psnBusy}
                      className="console-btn-primary rounded-lg px-3.5 py-1.5 text-xs"
                    >
                      Conectar
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={onFinish}
                className="console-btn-primary w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs"
              >
                {steamConnected || psnConnected
                  ? 'Entrar no TrophyHub'
                  : 'Pular e conectar depois'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

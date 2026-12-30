import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ConnectorInfo,
  PsnConnectionInfo,
  SteamConnectionInfo,
  SyncState,
} from '../types';
import { api, openExternalUrl } from '../api';

interface ConnectionsViewProps {
  steam: SteamConnectionInfo;
  psn?: PsnConnectionInfo;
  connectors: ConnectorInfo[];
  sync: SyncState;
  backupsCount: number;
  hasMockGames: boolean;
  onRefreshBootstrap: () => Promise<void>;
}

export const ConnectionsView: React.FC<ConnectionsViewProps> = ({
  steam,
  psn,
  connectors,
  sync,
  backupsCount,
  hasMockGames,
  onRefreshBootstrap,
}) => {
  const [popupLoading, setPopupLoading] = useState(false);
  const [showAdvancedKey, setShowAdvancedKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [steamIdInput, setSteamIdInput] = useState(steam.steam_id64 || '');
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);

  // Estados da PlayStation Network (3 modos: NPSSO manual, Popup Sony, ID Público)
  const [psnModeTab, setPsnModeTab] = useState<'npsso' | 'popup' | 'public_id'>('npsso');
  const [psnNpssoInput, setPsnNpssoInput] = useState('');
  const [psnPublicIdInput, setPsnPublicIdInput] = useState(psn?.online_id || '');
  const [psnLoading, setPsnLoading] = useState(false);

  const isConnected = Boolean(steam.steam_id64);
  const isPsnConnected = Boolean(psn?.connected);
  const isSyncingSteam = Boolean(
    sync.is_running && (!sync.active_source || sync.active_source === 'steam')
  );
  const isSyncingPsn = Boolean(sync.is_running && sync.active_source === 'psn');

  const handleGogStylePopupLogin = async () => {
    if (!window.trophyhubDesktop?.steamLoginPopup) {
      setFeedback({
        text: 'Abra pelo app desktop Electron para usar o login integrado via QR Code.',
        ok: false,
      });
      return;
    }

    setPopupLoading(true);
    setFeedback(null);
    try {
      const res = await window.trophyhubDesktop.steamLoginPopup();
      if (res.ok) {
        setFeedback({
          text: `Conta Steam ${res.persona_name ? `"${res.persona_name}"` : ''} conectada! Sincronizando sua biblioteca em segundo plano...`,
          ok: true,
        });
        await onRefreshBootstrap();
      } else if (!res.cancelled) {
        setFeedback({ text: 'Login cancelado ou não concluído.', ok: false });
      }
    } finally {
      setPopupLoading(false);
    }
  };

  const handleConnectLocalAccount = async (steamId64: string, persona: string) => {
    setFeedback(null);
    await api.connectLocalSteamAccount(steamId64, persona);
    setFeedback({
      text: `Conta local "${persona}" vinculada! Sincronizando biblioteca pública e jogos instalados...`,
      ok: true,
    });
    await onRefreshBootstrap();
  };

  const handleSaveAdvancedApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim() || !steamIdInput.trim()) {
      setFeedback({ text: 'Informe a API Key e o SteamID64.', ok: false });
      return;
    }
    const res = await api.saveSteamApiKey(apiKeyInput.trim(), steamIdInput.trim(), true);
    setFeedback({ text: res.message, ok: res.valid });
    await onRefreshBootstrap();
  };

  const handleDisconnect = async () => {
    if (window.trophyhubDesktop?.clearSteamSession) {
      await window.trophyhubDesktop.clearSteamSession();
    }
    await api.disconnectSteam();
    setFeedback({ text: 'Conta Steam desconectada deste dispositivo.', ok: true });
    await onRefreshBootstrap();
  };

  const handlePsnPopupLogin = async () => {
    if (!window.trophyhubDesktop?.psnLoginPopup) {
      setFeedback({
        text: 'Abra pelo app desktop Electron para usar a janela oficial da Sony.',
        ok: false,
      });
      return;
    }
    setPsnLoading(true);
    setFeedback(null);
    try {
      const res = await window.trophyhubDesktop.psnLoginPopup();
      if (res.ok) {
        setFeedback({
          text:
            res.message ||
            `Conta PlayStation ${res.online_id ? `"${res.online_id}"` : ''} conectada! Sincronizando jogos e troféus...`,
          ok: true,
        });
        await onRefreshBootstrap();
      } else if (!res.cancelled) {
        setFeedback({
          text: res.message || 'Login PlayStation não concluído.',
          ok: false,
        });
      }
    } finally {
      setPsnLoading(false);
    }
  };

  const handlePsnSaveNpsso = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = psnNpssoInput.trim();
    if (!raw) {
      setFeedback({ text: 'Cole o código NPSSO de 64 caracteres.', ok: false });
      return;
    }
    // Permite colar o JSON inteiro {"npsso":"..."} ou apenas o código puro
    let extracted = raw;
    try {
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.npsso) extracted = String(parsed.npsso).trim();
      }
    } catch {
      // usa string direta
    }
    setPsnLoading(true);
    setFeedback(null);
    try {
      let dpapiSaved = false;
      if (window.trophyhubDesktop?.savePsnSession) {
        const enc = await window.trophyhubDesktop.savePsnSession({
          npsso: extracted,
          auth_mode: 'npsso',
        });
        dpapiSaved = Boolean(enc?.saved);
      }
      const res = await api.connectPsn({
        npsso: extracted,
        auth_mode: 'npsso',
        auto_sync: true,
        persist_npsso_in_db: !dpapiSaved,
      });
      setFeedback({ text: res.message, ok: res.valid });
      if (res.valid) {
        if (dpapiSaved && res.online_id && window.trophyhubDesktop?.savePsnSession) {
          await window.trophyhubDesktop.savePsnSession({
            npsso: extracted,
            online_id: res.online_id,
            auth_mode: 'npsso',
          });
        }
        setPsnNpssoInput('');
        await onRefreshBootstrap();
      } else if (dpapiSaved && window.trophyhubDesktop?.clearPsnSession) {
        await window.trophyhubDesktop.clearPsnSession();
      }
    } finally {
      setPsnLoading(false);
    }
  };

  const handlePsnPublicIdLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const pid = psnPublicIdInput.trim();
    if (!pid) {
      setFeedback({ text: 'Informe o PSN Online ID público.', ok: false });
      return;
    }
    setPsnLoading(true);
    setFeedback(null);
    try {
      const res = await api.connectPsn({
        online_id: pid,
        auth_mode: 'public_id',
        auto_sync: true,
      });
      setFeedback({ text: res.message, ok: res.valid });
      if (res.valid) {
        await onRefreshBootstrap();
      }
    } finally {
      setPsnLoading(false);
    }
  };

  const handleDisconnectPsn = async () => {
    if (window.trophyhubDesktop?.clearPsnSession) {
      await window.trophyhubDesktop.clearPsnSession();
    }
    await api.disconnectPsn();
    setFeedback({ text: 'Conta PlayStation desconectada.', ok: true });
    await onRefreshBootstrap();
  };

  const handleManualBackup = async () => {
    const res = await api.createBackup();
    setFeedback({
      text: `Backup local criado com sucesso: ${res.filename}`,
      ok: true,
    });
    await onRefreshBootstrap();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-16">
      <div className="text-center space-y-1.5">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-white">
          Conexões & Dados
        </h1>
        <p className="text-xs text-slate-400">
          Conecte suas plataformas em 1 clique. Tudo fica salvo offline e criptografado no seu PC.
        </p>
      </div>

      {/* Faixa de Sincronização Automática Inteligente */}
      <section className="console-glass rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                sync.auto_sync_enabled !== false ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            <h2 className="text-xs font-bold text-white">
              Sincronização Automática de Conquistas & Troféus
            </h2>
          </div>
          <p className="text-[11px] text-slate-400">
            Atualiza automaticamente ao fechar jogos no PC e checa jogos recentes da Steam/PSN a
            cada 10 min (pausado durante gameplay).
            {sync.last_auto_check && (
              <span className="font-numeric text-slate-300">
                {' '}
                • Última checagem: {sync.last_auto_check}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={sync.is_running}
            onClick={async () => {
              const res = await api.checkIncrementalNow();
              setFeedback({
                text:
                  res.updated_games > 0
                    ? `${res.updated_games} jogo(s) recente(s) atualizado(s)!`
                    : 'Tudo já está atualizado nos seus jogos recentes.',
                ok: true,
              });
              await onRefreshBootstrap();
            }}
            className="console-btn-secondary rounded-full px-3.5 py-1.5 text-xs disabled:opacity-50"
          >
            Checar Recentes
          </button>
          <button
            type="button"
            onClick={async () => {
              const next = sync.auto_sync_enabled === false;
              await api.toggleAutoSync(next);
              await onRefreshBootstrap();
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              sync.auto_sync_enabled !== false
                ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200'
                : 'console-btn-secondary text-slate-400'
            }`}
          >
            {sync.auto_sync_enabled !== false ? 'Ativada' : 'Desativada'}
          </button>
        </div>
      </section>

      {feedback && (
        <div
          className={`console-glass rounded-xl px-4 py-3 text-xs font-medium ${
            feedback.ok
              ? 'border-emerald-400/30 text-emerald-300'
              : 'border-rose-400/30 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Card Principal: Steam (Estilo GOG Galaxy) */}
      <section className="console-glass rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                <QrCode className="h-4 w-4" />
              </div>
              <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-white">
                Steam
              </h2>
              {isConnected ? (
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {steam.persona_name
                    ? `Conectado (${steam.persona_name})`
                    : `ID ${steam.steam_id64}`}
                </span>
              ) : (
                <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-slate-400">
                  Não conectada
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Importa automaticamente seus jogos, capas em alta definição, tempo jogado, jogos instalados e conquistas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isConnected && (
              <>
                <button
                  type="button"
                  disabled={sync.is_running}
                  onClick={async () => {
                    await api.startSync('steam');
                    await onRefreshBootstrap();
                  }}
                  className="console-btn-secondary flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSteam ? 'animate-spin' : ''}`} />
                  {isSyncingSteam ? 'Sincronizando Steam...' : 'Sincronizar Steam'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  title="Desconectar conta Steam"
                  className="flex items-center gap-1.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 px-3 py-1.5 text-xs text-rose-300 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Botão 1-Clique QR Code / Login Oficial */}
        <div className="rounded-2xl bg-gradient-to-r from-indigo-500/10 via-sky-500/10 to-transparent border border-indigo-400/20 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-white flex items-center gap-2">
              <QrCode className="h-4 w-4 text-sky-400" />
              Conexão Rápida Oficial (Recomendado)
            </p>
            <p className="text-[11px] text-slate-300">
              Abre a janela oficial da Steam para entrar em segundos com o QR Code do celular — sem precisar de API Key nem deixar perfil público.
            </p>
          </div>

          <button
            type="button"
            disabled={popupLoading || sync.is_running}
            onClick={() => void handleGogStylePopupLogin()}
            className="console-btn-primary shrink-0 flex items-center gap-2 rounded-md px-4 py-2.5 text-xs disabled:opacity-50"
          >
            {popupLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <QrCode className="h-4 w-4" />
            )}
            {isConnected ? 'Reconectar via Steam' : 'Conectar com a Steam'}
          </button>
        </div>

        {/* Nota de Segurança Transparente */}
        <div className="flex items-start gap-2.5 text-[11px] text-slate-400 px-1">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            100% Local e Seguro: sua senha jamais passa pelo TrophyHub. O token temporário de leitura é criptografado com <strong>Windows DPAPI</strong> no seu próprio computador e não permite compras, trocas ou alterações na conta.
          </span>
        </div>

        {/* Detecção Automática sem Login (Contas da Steam instaladas no Windows) */}
        {steam.local_accounts.length > 0 && (
          <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] p-4 space-y-2.5">
            <p className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
              Steam detectada neste PC (Conexão sem login para perfis públicos):
            </p>
            <div className="flex flex-wrap gap-2">
              {steam.local_accounts.map((acc) => (
                <button
                  key={acc.steam_id64}
                  type="button"
                  onClick={() => void handleConnectLocalAccount(acc.steam_id64, acc.persona_name)}
                  className="flex items-center gap-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 px-3 py-1.5 text-xs text-slate-200 transition"
                >
                  <span className="font-medium text-white">{acc.persona_name}</span>
                  <span className="text-[10px] text-slate-400">({acc.steam_id64})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Progresso ao Vivo da Steam (aparece somente quando a Steam está sincronizando) */}
        {isSyncingSteam && (
          <div className="rounded-xl bg-indigo-500/10 border border-indigo-400/25 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-indigo-200">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {sync.message}
              </span>
              <span className="font-numeric font-semibold">
                {Math.round((sync.progress || 0) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-indigo-400 transition-all duration-300"
                style={{ width: `${Math.round((sync.progress || 0) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Acordeão Opcional: Modo Avançado (Steam API Key) */}
        <div className="border-t border-white/[0.06] pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedKey((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Modo Avançado (Steam Web API Key opcional)</span>
            {showAdvancedKey ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showAdvancedKey && (
            <form onSubmit={handleSaveAdvancedApiKey} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Steam Web API Key</span>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl('https://steamcommunity.com/dev/apikey')}
                      className="text-indigo-300 hover:underline"
                    >
                      Gerar chave ↗
                    </button>
                  </div>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="Chave de 32 caracteres..."
                    className="w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>SteamID64</span>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl('https://steamid.io/')}
                      className="text-indigo-300 hover:underline"
                    >
                      Descobrir ID ↗
                    </button>
                  </div>
                  <input
                    value={steamIdInput}
                    onChange={(e) => setSteamIdInput(e.target.value)}
                    placeholder="76561198..."
                    className="w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="rounded-xl bg-white/10 hover:bg-white/15 px-4 py-2 text-xs font-medium text-white transition"
              >
                Salvar API Key e Sincronizar
              </button>
            </form>
          )}
        </div>
      </section>

      {/* Card Principal: PlayStation Network (3 modos: NPSSO, Popup Sony e ID Público) */}
      <section className="console-glass rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
                <Gamepad2 className="h-4 w-4" />
              </div>
              <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-white">
                PlayStation Network
              </h2>
              {isPsnConnected ? (
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {psn?.online_id ? `Conectada (${psn.online_id})` : 'Conectada'}
                </span>
              ) : (
                <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-slate-400">
                  Não conectada
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {isPsnConnected
                ? `PS5 / PS4 / PS3 / Vita${
                    psn?.last_sync ? ` • Última sync: ${psn.last_sync}` : ''
                  }`
                : 'Conecte sem digitar senha no app (código NPSSO), pela janela oficial da Sony ou por busca pública de PSN ID.'}
            </p>
          </div>

          {isPsnConnected && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void api.startSync('psn')}
                disabled={sync.is_running}
                className="console-btn-secondary flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingPsn ? 'animate-spin' : ''}`} />
                {isSyncingPsn ? 'Sincronizando PSN...' : 'Sincronizar PSN'}
              </button>
              <button
                type="button"
                onClick={() => void handleDisconnectPsn()}
                title="Desconectar conta PlayStation"
                className="flex items-center gap-1.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 px-3 py-1.5 text-xs text-rose-300 transition"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Progresso ao Vivo da PlayStation (aparece exclusivamente no card da PSN) */}
        {isSyncingPsn && (
          <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-sky-200">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {sync.message}
              </span>
              <span className="font-numeric font-semibold">
                {Math.round((sync.progress || 0) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-sky-400 transition-all duration-300"
                style={{ width: `${Math.round((sync.progress || 0) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Seletor dos 3 modos de conexão PSN */}
        <div className="flex flex-wrap gap-1.5 border-b border-white/[0.06] pb-3">
          {(
            [
              ['npsso', '1. Código NPSSO (Sem senha)'],
              ['popup', '2. Janela Oficial Sony (1-clique)'],
              ['public_id', '3. Busca Pública por PSN ID'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPsnModeTab(key)}
              className={`rounded-lg px-3 py-1.5 text-xs transition ${
                psnModeTab === key
                  ? 'bg-white text-[#060608] font-bold'
                  : 'bg-white/[0.05] text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {psnModeTab === 'npsso' && (
          <form onSubmit={handlePsnSaveNpsso} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                Já está logado na PlayStation no seu navegador? Abra o link oficial, copie o código{' '}
                <code className="text-sky-300">npsso</code> (ou o JSON inteiro) e cole abaixo:
              </span>
              <button
                type="button"
                onClick={() =>
                  void openExternalUrl('https://ca.account.sony.com/api/v1/ssocookie')
                }
                className="flex items-center gap-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 px-3 py-1.5 text-[11px] font-semibold text-sky-200 transition"
              >
                Abrir link do código NPSSO
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={psnNpssoInput}
                onChange={(e) => setPsnNpssoInput(e.target.value)}
                placeholder='Cole o código de 64 caracteres ou {"npsso":"..."}'
                className="flex-1 rounded-xl bg-black/30 border border-white/10 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400/50"
              />
              <button
                type="submit"
                disabled={psnLoading}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white text-[#060608] hover:bg-slate-200 px-5 py-2 text-xs font-bold transition disabled:opacity-50"
              >
                {psnLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                Conectar & Sincronizar
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Traz jogos PS5/PS4/PS3/Vita, <strong>tempo jogado real</strong>, troféus em PT-BR e
              platinas exatas (mesmo em perfil privado).
            </p>
          </form>
        )}

        {psnModeTab === 'popup' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-300">
              Abre o site oficial da PlayStation em uma janela isolada do Electron (suporta 2FA e
              Passkey). Assim que você entrar, o TrophyHub captura o código NPSSO automaticamente e
              apaga os cookies da janela.
            </p>
            <button
              type="button"
              onClick={() => void handlePsnPopupLogin()}
              disabled={psnLoading}
              className="flex items-center gap-2 rounded-xl bg-white text-[#060608] hover:bg-slate-200 px-5 py-2.5 text-xs font-bold transition disabled:opacity-50"
            >
              {psnLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Conectar com Janela Oficial Sony
            </button>
          </div>
        )}

        {psnModeTab === 'public_id' && (
          <form onSubmit={handlePsnPublicIdLookup} className="space-y-3">
            <p className="text-xs text-slate-300">
              Informe qualquer <strong>PSN Online ID</strong> com troféus públicos (sem login).
              {psn?.has_npsso
                ? ' Como você já possui NPSSO ativo, a busca usará a API oficial da Sony diretamente.'
                : ' Sem NPSSO, tenta consultar via PSNProfiles público (sujeito a bloqueio anti-bot e sem horas jogadas).'}
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={psnPublicIdInput}
                onChange={(e) => setPsnPublicIdInput(e.target.value)}
                placeholder="Ex.: SeuPSNOnlineID"
                className="flex-1 rounded-xl bg-black/30 border border-white/10 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400/50"
              />
              <button
                type="submit"
                disabled={psnLoading}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-white text-[#060608] hover:bg-slate-200 px-5 py-2 text-xs font-bold transition disabled:opacity-50"
              >
                {psnLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
                Buscar Perfil Público
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Outras Plataformas (Arquitetura Modular connectors/) */}
      <section className="console-glass rounded-2xl p-6 space-y-4">
        <h2 className="font-display text-sm font-bold text-white">Ecossistema de Conectores</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {connectors
            .filter((c) => c.source_id !== 'steam' && c.source_id !== 'psn')
            .map((conn) => (
              <div
                key={conn.source_id}
                className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-3"
              >
                <span className="text-xs font-medium text-slate-200">{conn.display_name}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                    conn.is_available
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                      : 'bg-white/[0.05] text-slate-400'
                  }`}
                >
                  {conn.is_available ? 'Ativo' : 'Em breve (Fase 2)'}
                </span>
              </div>
            ))}
        </div>
      </section>

      {/* Banco Offline SQLite, Backups & Dados Mock */}
      <section className="console-glass rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display flex items-center gap-2 text-sm font-bold text-white">
              <Database className="h-4 w-4 text-indigo-400" />
              Banco Local Offline & Backups
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Última sincronização:{' '}
              <span className="font-numeric text-slate-300">{steam.last_sync || 'Nunca'}</span> •
              Backups salvos: <span className="font-numeric text-slate-300">{backupsCount}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleManualBackup()}
            className="flex items-center gap-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 px-3.5 py-2 text-xs font-medium text-white transition"
          >
            <Database className="h-3.5 w-3.5" />
            Criar Backup (.db + .json)
          </button>

          <button
            type="button"
            onClick={() => void api.openDataFolder()}
            className="flex items-center gap-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 px-3.5 py-2 text-xs text-slate-200 transition"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Abrir Pasta Local
          </button>

          <button
            type="button"
            onClick={async () => {
              await api.seedMock();
              await onRefreshBootstrap();
            }}
            className="flex items-center gap-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 px-3.5 py-2 text-xs text-slate-300 transition"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            Carregar Jogos Demo
          </button>

          {hasMockGames && (
            <button
              type="button"
              onClick={async () => {
                await api.clearMock();
                await onRefreshBootstrap();
              }}
              className="flex items-center gap-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 px-3.5 py-2 text-xs text-rose-300 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remover Jogos Demo
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

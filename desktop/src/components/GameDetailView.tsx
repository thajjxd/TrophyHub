import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  ExternalLink,
  HardDrive,
  Heart,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { Achievement, Game, PlayStatus } from '../types';
import {
  api,
  openAchievementGuideSearch,
  openExternalUrl,
} from '../api';
import { getGameHeroCandidates, getGameLogoCandidates, getGamePosterUrl } from '../steamAssets';
import { PerformanceTab } from './PerformanceTab';

interface GameDetailViewProps {
  gameId: number;
  initialGame?: Game;
  onBack: () => void;
  onGameUpdated: (game: Game) => void;
  onGameDeleted: (gameId: number) => void;
}

type AchFilter = 'all' | 'locked' | 'unlocked' | 'focused' | 'missable';

const STATUS_OPTIONS: { value: PlayStatus; label: string }[] = [
  { value: 'playing', label: 'Jogando' },
  { value: 'backlog', label: 'Na Fila' },
  { value: 'completed', label: 'Zerado' },
  { value: 'platinum', label: '★ Platinado' },
  { value: 'dropped', label: 'Pausado' },
];

export const GameDetailView: React.FC<GameDetailViewProps> = ({
  gameId,
  initialGame,
  onBack,
  onGameUpdated,
  onGameDeleted,
}) => {
  const [game, setGame] = useState<Game | null>(initialGame || null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingAch, setSyncingAch] = useState(false);

  const [section, setSection] = useState<'achievements' | 'performance' | 'notebook'>('achievements');
  const [achFilter, setAchFilter] = useState<AchFilter>('all');
  const [achSearch, setAchSearch] = useState('');

  const [notes, setNotes] = useState('');
  const [guides, setGuides] = useState('');
  const [editHours, setEditHours] = useState('0');
  const [editPct, setEditPct] = useState('0');
  const [savedToast, setSavedToast] = useState(false);

  const [newAchName, setNewAchName] = useState('');
  const [newAchDesc, setNewAchDesc] = useState('');

  // Fallback progressivo para library_hero.jpg e logo.png
  const [heroIdx, setHeroIdx] = useState(0);
  const [logoIdx, setLogoIdx] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setHeroIdx(0);
    setLogoIdx(0);
    setLogoFailed(false);

    api
      .getGameDetail(gameId)
      .then((res) => {
        if (cancelled) return;
        setGame(res.game);
        setAchievements(res.achievements);
        setNotes(res.game.personal_notes || '');
        setGuides(res.game.guide_links || '');
        setEditHours(String(res.game.playtime_hours || 0));
        setEditPct(String(Math.round(res.game.progress_pct || 0)));
        onGameUpdated(res.game);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const heroCandidates = useMemo(() => (game ? getGameHeroCandidates(game) : []), [game]);
  const logoCandidates = useMemo(() => (game ? getGameLogoCandidates(game) : []), [game]);
  const accent = game?.dominant_color || '#6366f1';
  const posterSrc = game ? getGamePosterUrl(game) : '';
  const activeHeroSrc = heroCandidates[heroIdx] || posterSrc;
  const activeLogoSrc = !logoFailed ? logoCandidates[logoIdx] || '' : '';

  const filteredAchievements = useMemo(() => {
    const q = achSearch.trim().toLowerCase();
    return achievements.filter((a) => {
      if (achFilter === 'locked' && a.unlocked) return false;
      if (achFilter === 'unlocked' && !a.unlocked) return false;
      if (achFilter === 'focused' && !a.is_focused) return false;
      if (achFilter === 'missable' && !a.is_missable) return false;
      if (q && !`${a.name} ${a.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [achievements, achFilter, achSearch]);

  const parsedGuideUrls = useMemo(
    () =>
      guides
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('http://') || l.startsWith('https://')),
    [guides]
  );

  const handleStatusChange = async (newStatus: PlayStatus) => {
    if (!game) return;
    const res = await api.updateGame(game.id, { play_status: newStatus });
    setGame(res.game);
    onGameUpdated(res.game);
  };

  const handleToggleFavorite = async () => {
    if (!game) return;
    const res = await api.updateGame(game.id, { is_favorite: !game.is_favorite });
    setGame(res.game);
    onGameUpdated(res.game);
  };

  const handleToggleAch = async (
    ach: Achievement,
    field: 'is_focused' | 'is_missable' | 'unlocked'
  ) => {
    const res = await api.patchAchievement(ach.id, { [field]: !ach[field] });
    setAchievements((prev) =>
      prev.map((item) => (item.id === ach.id ? res.achievement : item))
    );
    if (res.game) {
      setGame(res.game);
      onGameUpdated(res.game);
    }
  };

  const handleRefreshAchievements = async () => {
    if (!game || syncingAch) return;
    setSyncingAch(true);
    try {
      const res = await api.syncGameAchievements(game.id);
      setGame(res.game);
      setAchievements(res.achievements);
      onGameUpdated(res.game);
    } finally {
      setSyncingAch(false);
    }
  };

  const handleSaveNotebook = async () => {
    if (!game) return;
    const patch: Parameters<typeof api.updateGame>[1] = {
      personal_notes: notes,
      guide_links: guides,
    };
    if (game.source === 'manual') {
      patch.playtime_hours = parseFloat(editHours.replace(',', '.')) || 0;
      if (achievements.length === 0) {
        patch.manual_progress_pct = Math.min(
          100,
          Math.max(0, parseFloat(editPct.replace(',', '.')) || 0)
        );
      }
    }
    const res = await api.updateGame(game.id, patch);
    setGame(res.game);
    onGameUpdated(res.game);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2200);
  };

  const handleAddManualTrophy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!game || !newAchName.trim()) return;
    const res = await api.addManualAchievement(game.id, {
      name: newAchName.trim(),
      description: newAchDesc.trim(),
    });
    setAchievements((prev) => [...prev, res.achievement]);
    setGame(res.game);
    onGameUpdated(res.game);
    setNewAchName('');
    setNewAchDesc('');
  };

  const handleDelete = async () => {
    if (!game) return;
    if (!window.confirm(`Remover "${game.title}" da sua biblioteca local?`)) return;
    await api.deleteGame(game.id);
    onGameDeleted(game.id);
  };

  if (!game) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-white/80" />
      </div>
    );
  }

  const missableCount = achievements.filter((a) => a.is_missable).length;
  const focusedCount = achievements.filter((a) => a.is_focused && !a.unlocked).length;
  const isPcGame =
    game.source === 'steam' ||
    (game.source === 'manual' &&
      !/^(ps|playstation|xbox|nintendo|switch)/i.test(game.platform_label || ''));
  const activeSection = section === 'performance' && !isPcGame ? 'achievements' : section;

  return (
    <div className="pb-20">
      {/* =================================================================
          HERO FULL-BLEED DO JOGO (passando por trás da TopNav)
          ================================================================= */}
      <section className="relative min-h-[52vh] w-full overflow-hidden pt-20 pb-10">
        {game.source === 'steam' || Boolean(game.hero_url) ? (
          <>
            {activeHeroSrc && (
              <img
                src={activeHeroSrc}
                alt=""
                aria-hidden
                onError={() => {
                  if (heroIdx + 1 < heroCandidates.length) setHeroIdx((i) => i + 1);
                }}
                className="hero-crossfade pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
              />
            )}

            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `
                  radial-gradient(ellipse 70% 75% at 18% 35%, ${accent}4a 0%, transparent 65%),
                  linear-gradient(90deg, rgba(6,6,8,0.94) 0%, rgba(6,6,8,0.62) 45%, rgba(6,6,8,0.18) 80%, rgba(6,6,8,0.45) 100%),
                  linear-gradient(180deg, rgba(6,6,8,0.42) 0%, rgba(6,6,8,0.12) 40%, rgba(6,6,8,0.85) 85%, #060608 100%)
                `,
              }}
            />
          </>
        ) : (
          <>
            {/* Jogos PSN / Manuais: capa no formato original à direita + gradiente atmosférico da cor dominante */}
            {(game.cover_url || posterSrc) && (
              <img
                src={game.cover_url || posterSrc}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full object-cover scale-125 blur-3xl opacity-35 saturate-150 select-none"
              />
            )}

            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `
                  radial-gradient(ellipse 65% 85% at 78% 42%, ${accent}55 0%, transparent 68%),
                  radial-gradient(ellipse 60% 75% at 18% 35%, ${accent}38 0%, transparent 68%),
                  linear-gradient(90deg, rgba(6,6,8,0.94) 0%, rgba(6,6,8,0.72) 48%, rgba(6,6,8,0.32) 82%, rgba(6,6,8,0.55) 100%),
                  linear-gradient(180deg, rgba(6,6,8,0.38) 0%, rgba(6,6,8,0.14) 45%, rgba(6,6,8,0.86) 86%, #060608 100%)
                `,
              }}
            />

            {(game.cover_url || posterSrc) && (
              <div className="pointer-events-none hidden md:flex absolute right-12 lg:right-20 top-24 bottom-10 z-[5] items-center justify-end">
                <img
                  src={game.cover_url || posterSrc}
                  alt={game.title}
                  className="hero-crossfade h-full max-h-[300px] w-auto max-w-[300px] rounded-2xl object-contain shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/15 select-none"
                />
              </div>
            )}
          </>
        )}

        <div className="relative z-10 px-6 sm:px-12 space-y-8">
          {/* Controles superiores */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="console-btn-secondary flex items-center gap-2 rounded-full px-4 py-1.5 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
              Voltar
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleFavorite()}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  game.is_favorite
                    ? 'bg-rose-500/25 border border-rose-400/40 text-rose-200'
                    : 'console-btn-secondary'
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${game.is_favorite ? 'fill-current text-rose-400' : ''}`}
                  strokeWidth={2.2}
                />
                {game.is_favorite ? 'Favorito' : 'Favoritar'}
              </button>

              {(game.source === 'steam' || game.source === 'psn') && (
                <>
                  <button
                    type="button"
                    onClick={handleRefreshAchievements}
                    disabled={syncingAch}
                    className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncingAch ? 'animate-spin' : ''}`}
                      strokeWidth={2}
                    />
                    {syncingAch
                      ? 'Atualizando...'
                      : game.source === 'psn'
                        ? 'Sincronizar Troféus'
                        : 'Sincronizar Conquistas'}
                  </button>
                  {game.source === 'steam' && (
                    <button
                      type="button"
                      onClick={() =>
                        void openExternalUrl(
                          `https://steamcommunity.com/app/${game.external_id}/guides/`
                        )
                      }
                      className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
                    >
                      Guias Steam
                      <ExternalLink className="h-3 w-3" strokeWidth={2} />
                    </button>
                  )}
                </>
              )}

              {(game.source === 'manual' || game.is_mock) && (
                <button
                  type="button"
                  onClick={handleDelete}
                  title="Remover jogo"
                  className="console-glass flex h-8 w-8 items-center justify-center rounded-full text-rose-300 hover:bg-rose-500/25 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>
          </div>

          {/* Logo/Título + Ações Principais */}
          <div className="max-w-3xl space-y-5 pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="console-glass rounded-full px-3 py-0.5 font-semibold text-white">
                {game.platform_label}
              </span>
              {game.is_installed && (
                <span className="console-glass flex items-center gap-1.5 rounded-full px-3 py-0.5 text-emerald-300">
                  <HardDrive className="h-3 w-3" strokeWidth={2.2} />
                  Instalado no PC
                </span>
              )}
              {game.is_platinum && (
                <span className="console-glass font-numeric flex items-center gap-1.5 rounded-full px-3 py-0.5 font-semibold text-amber-300">
                  <Trophy className="h-3 w-3" strokeWidth={2.2} />
                  Platinado 100%
                </span>
              )}
            </div>

            {activeLogoSrc ? (
              <img
                src={activeLogoSrc}
                alt={game.title}
                onError={() => {
                  if (logoIdx + 1 < logoCandidates.length) setLogoIdx((i) => i + 1);
                  else setLogoFailed(true);
                }}
                className="max-h-24 max-w-[340px] object-contain object-left drop-shadow-[0_12px_28px_rgba(0,0,0,0.85)]"
              />
            ) : (
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-[-0.025em] text-white drop-shadow-sm">
                {game.title}
              </h1>
            )}

            <div className="flex flex-wrap items-center gap-6 text-xs text-slate-200">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-300" strokeWidth={2} />
                <strong className="font-numeric text-white">{game.playtime_hours}h</strong> jogadas
              </span>
              <span className="flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-amber-300" strokeWidth={2} />
                {game.total_achievements > 0 ? (
                  <>
                    <strong className="font-numeric text-white">
                      {game.unlocked_achievements}/{game.total_achievements}
                    </strong>{' '}
                    conquistas{' '}
                    <span className="font-numeric text-slate-300">({game.progress_pct}%)</span>
                  </>
                ) : (
                  <>
                    <strong className="font-numeric text-white">{game.progress_pct}%</strong> concluído
                  </>
                )}
              </span>
              {focusedCount > 0 && (
                <span className="font-numeric flex items-center gap-1 text-white">
                  <Target className="h-3.5 w-3.5" strokeWidth={2.2} />
                  {focusedCount} em foco
                </span>
              )}
              {missableCount > 0 && (
                <span className="font-numeric flex items-center gap-1 text-orange-300">
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2.2} />
                  {missableCount} perdível(is)
                </span>
              )}
            </div>

            {/* Barra de Progresso Minimalista */}
            <div className="h-[3px] w-full max-w-lg overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full transition-all duration-500"
                style={{
                  width: `${Math.min(100, Math.max(0, game.progress_pct))}%`,
                  backgroundColor: game.is_platinum ? '#fbbf24' : '#ffffff',
                }}
              />
            </div>

            {/* Botão Branco Primário + Pílulas de Status em Vidro Fosco */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {game.launch_uri && (
                <button
                  type="button"
                  onClick={() => void openExternalUrl(game.launch_uri)}
                  className="console-btn-primary flex items-center gap-2 rounded-lg px-7 py-2.5 text-sm"
                >
                  <Play className="h-4 w-4 fill-current" strokeWidth={2.2} />
                  {game.is_installed ? 'Jogar' : 'Abrir na Steam'}
                </button>
              )}

              <div className="console-glass flex flex-wrap items-center gap-1 rounded-lg p-1">
                {STATUS_OPTIONS.map((opt) => {
                  const active = game.play_status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => void handleStatusChange(opt.value)}
                      className={`rounded-md px-3 py-1.5 text-[11px] transition ${
                        active
                          ? 'bg-white text-[#060608] font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================
          CONTEÚDO ABAIXO DO HERO (Conquistas em linhas limpas + Caderno)
          ================================================================= */}
      <div className="px-6 sm:px-12 space-y-6 pt-2">
        {/* Abas Limpas */}
        <div className="flex items-center gap-8 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSection('achievements')}
            className={`flex items-center gap-2 pb-3 text-xs font-bold uppercase tracking-wider border-b-2 transition focus:outline-none ${
              activeSection === 'achievements'
                ? 'border-white text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" strokeWidth={2.2} />
            Conquistas <span className="font-numeric">({achievements.length})</span>
          </button>

          {isPcGame && (
            <button
              type="button"
              onClick={() => setSection('performance')}
              className={`flex items-center gap-2 pb-3 text-xs font-bold uppercase tracking-wider border-b-2 transition focus:outline-none ${
                activeSection === 'performance'
                  ? 'border-white text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" strokeWidth={2.2} />
              Desempenho
            </button>
          )}

          <button
            type="button"
            onClick={() => setSection('notebook')}
            className={`flex items-center gap-2 pb-3 text-xs font-bold uppercase tracking-wider border-b-2 transition focus:outline-none ${
              activeSection === 'notebook'
                ? 'border-white text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" strokeWidth={2.2} />
            Caderno & Guias
          </button>
        </div>

        {activeSection === 'achievements' ? (
          <div className="space-y-4">
            {/* Filtros + Busca */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'Todas'],
                    ['locked', 'Bloqueadas'],
                    ['unlocked', 'Desbloqueadas'],
                    ['focused', 'Em Foco'],
                    ['missable', 'Perdíveis'],
                  ] as [AchFilter, string][]
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAchFilter(key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs transition ${
                      achFilter === key
                        ? 'bg-white text-[#060608] font-bold'
                        : 'console-glass text-slate-300 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                  strokeWidth={2}
                />
                <input
                  value={achSearch}
                  onChange={(e) => setAchSearch(e.target.value)}
                  placeholder="Buscar conquista..."
                  className="console-glass w-full rounded-full pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-white/40"
                />
              </div>
            </div>

            {game.source === 'manual' && (
              <form
                onSubmit={handleAddManualTrophy}
                className="console-glass flex flex-wrap items-center gap-2 rounded-lg p-3"
              >
                <input
                  value={newAchName}
                  onChange={(e) => setNewAchName(e.target.value)}
                  placeholder="Adicionar novo troféu/conquista..."
                  className="flex-1 min-w-[180px] rounded-md bg-white/[0.05] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none"
                />
                <input
                  value={newAchDesc}
                  onChange={(e) => setNewAchDesc(e.target.value)}
                  placeholder="Descrição opcional"
                  className="flex-1 min-w-[180px] rounded-md bg-white/[0.05] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="console-btn-primary flex items-center gap-1 rounded-md px-3.5 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
                  Adicionar
                </button>
              </form>
            )}

            {/* Lista de Conquistas em Linhas Limpas separadas apenas por 1px rgba(255,255,255,0.06) */}
            {loading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-5 w-5 animate-spin text-white/70" />
              </div>
            ) : filteredAchievements.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <p className="text-sm font-medium text-slate-300">
                  {achievements.length === 0
                    ? 'Nenhuma conquista sincronizada para este jogo ainda.'
                    : 'Nenhuma conquista encontrada neste filtro.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {filteredAchievements.map((ach) => (
                  <div
                    key={ach.id}
                    className="group flex items-center justify-between gap-4 py-3.5 px-2 -mx-2 rounded-lg hover:bg-white/[0.035] transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      {game.source === 'manual' ? (
                        <button
                          type="button"
                          onClick={() => void handleToggleAch(ach, 'unlocked')}
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition ${
                            ach.unlocked
                              ? 'bg-emerald-500 text-[#060608]'
                              : 'bg-white/[0.06] text-slate-400 hover:bg-white/[0.12]'
                          }`}
                        >
                          <Check className="h-4 w-4" strokeWidth={2.6} />
                        </button>
                      ) : ach.icon_url ? (
                        <img
                          src={ach.icon_url}
                          alt=""
                          loading="lazy"
                          className={`h-11 w-11 shrink-0 rounded-md object-cover ${
                            ach.unlocked ? 'ring-1 ring-emerald-400/40' : 'grayscale opacity-55'
                          }`}
                        />
                      ) : (
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${
                            ach.unlocked
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-white/[0.05] text-slate-500'
                          }`}
                        >
                          {ach.unlocked ? (
                            <Check className="h-4 w-4" strokeWidth={2.4} />
                          ) : (
                            <Lock className="h-4 w-4" strokeWidth={2} />
                          )}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4
                            className={`text-sm font-semibold ${
                              ach.unlocked ? 'text-white' : 'text-slate-200'
                            }`}
                          >
                            {ach.name}
                          </h4>
                          {ach.unlocked && (
                            <span className="text-[11px] font-medium text-emerald-400">
                              Desbloqueada
                              {ach.unlock_time ? ` • ${ach.unlock_time}` : ''}
                            </span>
                          )}
                          {ach.rarity_pct !== null && (
                            <span className="font-numeric text-[11px] text-slate-500">
                              {ach.rarity_pct}% dos jogadores
                            </span>
                          )}
                        </div>
                        {ach.description && (
                          <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">
                            {ach.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleAch(ach, 'is_missable')}
                        className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] transition ${
                          ach.is_missable
                            ? 'bg-orange-500/25 text-orange-200 font-semibold'
                            : 'text-slate-400 hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
                        <span className="hidden sm:inline">Perdível</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleAch(ach, 'is_focused')}
                        className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] transition ${
                          ach.is_focused
                            ? 'bg-white text-[#060608] font-bold'
                            : 'text-slate-400 hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <Target className="h-3.5 w-3.5" strokeWidth={2} />
                        <span className="hidden sm:inline">Foco</span>
                      </button>

                      {!ach.unlocked && (
                        <button
                          type="button"
                          onClick={() => openAchievementGuideSearch(game.title, ach.name)}
                          className="console-btn-secondary flex items-center gap-1 rounded-md px-3 py-1.5 text-[11px]"
                        >
                          Guia
                          <ExternalLink className="h-3 w-3" strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeSection === 'performance' && isPcGame ? (
          <PerformanceTab game={game} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 pt-2">
            <div className="lg:col-span-2 space-y-5">
              <div>
                <label className="block text-xs font-semibold text-white mb-2">
                  Anotações Pessoais (rotas, saves de backup, builds, lembretes)
                </label>
                <textarea
                  rows={6}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Escreva suas anotações para a platina deste jogo..."
                  className="console-glass w-full rounded-lg p-3.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-white/35"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-white mb-2">
                  Links de Guias Salvos (YouTube, PSNProfiles, Wiki — 1 por linha)
                </label>
                <textarea
                  rows={3}
                  value={guides}
                  onChange={(e) => setGuides(e.target.value)}
                  placeholder="https://psnprofiles.com/guides/..."
                  className="console-glass font-numeric w-full rounded-lg p-3.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-white/35"
                />
              </div>

              {game.source === 'manual' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Horas Jogadas</label>
                    <input
                      value={editHours}
                      onChange={(e) => setEditHours(e.target.value)}
                      className="console-glass font-numeric w-full rounded-md px-3 py-2 text-xs text-white"
                    />
                  </div>
                  {achievements.length === 0 && (
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Progresso (%)</label>
                      <input
                        value={editPct}
                        onChange={(e) => setEditPct(e.target.value)}
                        className="console-glass font-numeric w-full rounded-md px-3 py-2 text-xs text-white"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={handleSaveNotebook}
                  className="console-btn-primary rounded-md px-5 py-2 text-xs"
                >
                  Salvar Anotações
                </button>
                {savedToast && (
                  <span className="text-xs font-medium text-emerald-300">
                    ✓ Salvo offline no SQLite
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Atalhos de Guias
              </h3>

              <button
                type="button"
                onClick={() =>
                  void openExternalUrl(
                    `https://www.google.com/search?q=${encodeURIComponent(
                      game.title + ' trophy achievement guide roadmap'
                    )}`
                  )
                }
                className="console-btn-secondary flex w-full items-center justify-between rounded-md px-3.5 py-2.5 text-xs"
              >
                <span>Buscar Roadmap / Guia Geral</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" strokeWidth={2} />
              </button>

              <button
                type="button"
                onClick={() =>
                  void openExternalUrl(
                    `https://www.youtube.com/results?search_query=${encodeURIComponent(
                      game.title + ' platinum trophy guide'
                    )}`
                  )
                }
                className="console-btn-secondary flex w-full items-center justify-between rounded-md px-3.5 py-2.5 text-xs"
              >
                <span>Buscar Guia no YouTube</span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-300" strokeWidth={2} />
              </button>

              {parsedGuideUrls.length > 0 && (
                <div className="pt-3 space-y-2 border-t border-white/[0.06]">
                  <p className="text-[11px] text-slate-400">Seus links salvos:</p>
                  {parsedGuideUrls.map((url, idx) => {
                    let host = url;
                    try {
                      host = new URL(url).hostname.replace('www.', '');
                    } catch {
                      // ignore
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void openExternalUrl(url)}
                        className="console-btn-secondary flex w-full items-center justify-between rounded-md px-3.5 py-2 text-xs"
                      >
                        <span className="truncate">{host}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dices,
  Flame,
  HardDrive,
  Info,
  Play,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { DashboardStats, Game } from '../types';
import { openExternalUrl, resolveCoverUrl } from '../api';
import { getGameHeroCandidates, getGameLogoCandidates } from '../steamAssets';
import { GamePosterCard } from './GamePosterCard';

interface HomeLauncherViewProps {
  games: Game[];
  stats: DashboardStats;
  hasMockGames: boolean;
  steamConnected: boolean;
  onHeroColorChange: (color: string) => void;
  onSelectGame: (gameId: number) => void;
  onOpenLibrary: () => void;
  onOpenConnections: () => void;
}

interface HorizontalRailProps {
  title: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const HorizontalRail: React.FC<HorizontalRailProps> = ({
  title,
  icon,
  actionLabel,
  onAction,
  children,
}) => {
  const railRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (dir: -1 | 1) => {
    if (!railRef.current) return;
    railRef.current.scrollBy({
      left: dir * Math.max(420, railRef.current.clientWidth * 0.72),
      behavior: 'smooth',
    });
  };

  return (
    <section className="group/rail space-y-4">
      <div className="flex items-center justify-between px-6 sm:px-12">
        <h2 className="font-display flex items-center gap-2.5 text-lg font-bold text-white">
          {icon}
          {title}
        </h2>

        <div className="flex items-center gap-2">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="mr-2 flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white transition"
            >
              {actionLabel}
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label="Rolar para esquerda"
            className="console-glass flex h-8 w-8 items-center justify-center rounded-full text-slate-200 hover:bg-white/15 hover:text-white transition"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label="Rolar para direita"
            className="console-glass flex h-8 w-8 items-center justify-center rounded-full text-slate-200 hover:bg-white/15 hover:text-white transition"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>
      </div>

      <div
        ref={railRef}
        className="horizontal-rail flex gap-5 overflow-x-auto px-6 sm:px-12 py-3 -my-3"
      >
        {children}
      </div>
    </section>
  );
};

export const HomeLauncherView: React.FC<HomeLauncherViewProps> = ({
  games,
  stats,
  hasMockGames,
  steamConnected,
  onHeroColorChange,
  onSelectGame,
  onOpenLibrary,
  onOpenConnections,
}) => {
  const defaultHero = stats.playing_games[0] || stats.recent_games[0];
  const [hoveredHeroGame, setHoveredHeroGame] = useState<Game | null>(null);
  const heroGame = hoveredHeroGame || defaultHero;

  // Fallback progressivo para library_hero.jpg e logo.png
  const [heroImgIdx, setHeroImgIdx] = useState(0);
  const [logoImgIdx, setLogoImgIdx] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);

  const heroCandidates = useMemo(
    () => (heroGame ? getGameHeroCandidates(heroGame) : []),
    [heroGame]
  );
  const logoCandidates = useMemo(
    () => (heroGame ? getGameLogoCandidates(heroGame) : []),
    [heroGame]
  );

  useEffect(() => {
    setHeroImgIdx(0);
    setLogoImgIdx(0);
    setLogoFailed(false);
    if (heroGame?.dominant_color) {
      onHeroColorChange(heroGame.dominant_color);
    }
  }, [heroGame?.id, heroGame?.dominant_color, onHeroColorChange]);

  const realGames = useMemo(() => games.filter((g) => !g.is_app), [games]);

  const installedGames = useMemo(
    () => realGames.filter((g) => g.is_installed),
    [realGames]
  );

  const almostPlatinum = useMemo(
    () =>
      realGames
        .filter((g) => !g.is_platinum && g.progress_pct >= 25)
        .sort((a, b) => b.progress_pct - a.progress_pct)
        .slice(0, 12),
    [realGames]
  );

  // Roleta "O que jogar hoje?"
  const roulettePool = useMemo(() => {
    const candidates = realGames.filter((g) => !g.is_platinum);
    return candidates.length > 0 ? candidates : realGames;
  }, [realGames]);
  const [rouletteIdx, setRouletteIdx] = useState(0);
  const pickedGame =
    roulettePool.length > 0 ? roulettePool[rouletteIdx % roulettePool.length] : undefined;

  const spinRoulette = () => {
    if (roulettePool.length <= 1) return;
    let next = Math.floor(Math.random() * roulettePool.length);
    if (next === rouletteIdx % roulettePool.length) {
      next = (next + 1) % roulettePool.length;
    }
    setRouletteIdx(next);
  };

  const activeHeroSrc = heroCandidates[heroImgIdx] || '';
  const activeLogoSrc = !logoFailed ? logoCandidates[logoImgIdx] || '' : '';
  const heroAccent = heroGame?.dominant_color || '#6366f1';

  return (
    <div className="space-y-12 pb-20">
      {/* =================================================================
          BOAS-VINDAS LIMPO QUANDO A BIBLIOTECA ESTÁ VAZIA (1ª ABERTURA)
          ================================================================= */}
      {!heroGame && (
        <section className="relative min-h-[72vh] w-full flex items-center justify-center px-6 sm:px-12 pt-20">
          <div className="max-w-xl text-center space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl console-glass text-white shadow-2xl">
              <Sparkles className="h-7 w-7 text-indigo-300" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-[-0.025em] text-white">
                Bem-vindo ao TrophyHub
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                Conecte sua conta da <strong className="text-slate-200">Steam</strong> ou{' '}
                <strong className="text-slate-200">PlayStation Network</strong> para sincronizar sua
                biblioteca, conquistas, platinas e horas jogadas automaticamente.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenConnections}
                className="console-btn-primary rounded-full px-7 py-3 text-sm"
              >
                Conectar Steam ou PlayStation
              </button>
            </div>
          </div>
        </section>
      )}

      {/* =================================================================
          HERO CINEMÁTICO FULL-BLEED (64vh) — PS5 / Apple TV+
          ================================================================= */}
      {heroGame && (
        <section className="relative h-[64vh] min-h-[470px] max-h-[680px] w-full overflow-hidden">
          {heroGame.source === 'steam' || Boolean(heroGame.hero_url) ? (
            <>
              {/* Imagem Full-Bleed library_hero.jpg com crossfade suave */}
              {activeHeroSrc && (
                <img
                  key={`${heroGame.id}-${heroImgIdx}`}
                  src={activeHeroSrc}
                  alt=""
                  aria-hidden
                  onError={() => {
                    if (heroImgIdx + 1 < heroCandidates.length) {
                      setHeroImgIdx((i) => i + 1);
                    }
                  }}
                  className="hero-crossfade pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
                />
              )}

              {/* Máscaras cinematográficas (esquerda + base -> #060608) + Ambient Glow sutil */}
              <div
                className="pointer-events-none absolute inset-0 transition-all duration-700"
                style={{
                  background: `
                    radial-gradient(ellipse 65% 70% at 15% 45%, ${heroAccent}38 0%, transparent 65%),
                    linear-gradient(90deg, rgba(6,6,8,0.94) 0%, rgba(6,6,8,0.62) 42%, rgba(6,6,8,0.12) 78%, rgba(6,6,8,0.35) 100%),
                    linear-gradient(180deg, rgba(6,6,8,0.32) 0%, rgba(6,6,8,0.08) 45%, rgba(6,6,8,0.82) 86%, #060608 100%)
                  `,
                }}
              />
            </>
          ) : (
            <>
              {/* Jogos PSN / Manuais: arte no formato original à direita + gradiente da cor dominante */}
              {(heroGame.cover_url || activeHeroSrc) && (
                <img
                  key={`blur-${heroGame.id}`}
                  src={heroGame.cover_url || activeHeroSrc}
                  alt=""
                  aria-hidden
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover scale-125 blur-3xl opacity-35 saturate-150 select-none"
                />
              )}

              <div
                className="pointer-events-none absolute inset-0 transition-all duration-700"
                style={{
                  background: `
                    radial-gradient(ellipse 65% 85% at 78% 45%, ${heroAccent}55 0%, transparent 68%),
                    radial-gradient(ellipse 60% 70% at 15% 45%, ${heroAccent}38 0%, transparent 65%),
                    linear-gradient(90deg, rgba(6,6,8,0.94) 0%, rgba(6,6,8,0.72) 48%, rgba(6,6,8,0.30) 82%, rgba(6,6,8,0.52) 100%),
                    linear-gradient(180deg, rgba(6,6,8,0.32) 0%, rgba(6,6,8,0.10) 45%, rgba(6,6,8,0.84) 86%, #060608 100%)
                  `,
                }}
              />

              {(heroGame.cover_url || activeHeroSrc) && (
                <div className="pointer-events-none hidden md:flex absolute right-12 lg:right-20 top-24 bottom-12 z-[5] items-center justify-end">
                  <img
                    key={`art-${heroGame.id}`}
                    src={heroGame.cover_url || activeHeroSrc}
                    alt={heroGame.title}
                    className="hero-crossfade h-full max-h-[340px] w-auto max-w-[340px] rounded-2xl object-contain shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/15 select-none"
                  />
                </div>
              )}
            </>
          )}

          {/* Banner Demo discreto se aplicável */}
          {hasMockGames && !steamConnected && (
            <div className="absolute top-20 inset-x-6 sm:inset-x-12 z-20 flex items-center justify-between gap-4 console-glass rounded-lg px-4 py-2">
              <span className="flex items-center gap-2 text-xs text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                Modo demonstração ativo. Conecte sua Steam para puxar sua coleção real.
              </span>
              <button
                type="button"
                onClick={onOpenConnections}
                className="console-btn-primary rounded-md px-3 py-1 text-[11px]"
              >
                Conectar Conta
              </button>
            </div>
          )}

          {/* Conteúdo Flutuante sobre o Degradê */}
          <div className="relative z-10 flex h-full flex-col justify-end px-6 sm:px-12 pb-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
              {/* Esquerda: Logo transparente do jogo (ou Título 800), Metadados e CTAs */}
              <div className="max-w-2xl space-y-5">
                {activeLogoSrc ? (
                  <img
                    key={`logo-${heroGame.id}-${logoImgIdx}`}
                    src={activeLogoSrc}
                    alt={heroGame.title}
                    onError={() => {
                      if (logoImgIdx + 1 < logoCandidates.length) {
                        setLogoImgIdx((i) => i + 1);
                      } else {
                        setLogoFailed(true);
                      }
                    }}
                    className="hero-crossfade max-h-28 max-w-[360px] object-contain object-left drop-shadow-[0_12px_28px_rgba(0,0,0,0.8)]"
                  />
                ) : (
                  <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-[-0.025em] text-white drop-shadow-[0_8px_24px_rgba(0,0,0,0.75)]">
                    {heroGame.title}
                  </h1>
                )}

                {/* Metadados limpos em JetBrains Mono */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-200">
                  <span className="console-glass rounded-full px-3 py-1 font-semibold text-white">
                    {heroGame.platform_label}
                  </span>
                  {heroGame.is_installed && (
                    <span className="console-glass flex items-center gap-1.5 rounded-full px-3 py-1 text-emerald-300">
                      <HardDrive className="h-3 w-3" strokeWidth={2.2} />
                      Instalado
                    </span>
                  )}
                  <span className="flex items-center gap-1.5 text-slate-200/90">
                    <Clock className="h-3.5 w-3.5 text-slate-300" strokeWidth={2} />
                    <strong className="font-numeric text-white">{heroGame.playtime_hours}h</strong>
                  </span>
                  {(heroGame.total_achievements > 0 || heroGame.progress_pct > 0) && (
                    <span className="flex items-center gap-1.5 text-slate-200/90">
                      <Trophy className="h-3.5 w-3.5 text-amber-300" strokeWidth={2} />
                      <strong className="font-numeric text-white">
                        {Math.round(heroGame.progress_pct)}%
                      </strong>
                      {heroGame.total_achievements > 0 && (
                        <span className="font-numeric text-slate-400">
                          ({heroGame.unlocked_achievements}/{heroGame.total_achievements})
                        </span>
                      )}
                    </span>
                  )}
                </div>

                {/* Botões Primário Branco Sólido + Secundário Vidro Fosco */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {heroGame.launch_uri && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(heroGame.launch_uri)}
                      className="console-btn-primary flex items-center gap-2.5 rounded-lg px-7 py-3 text-sm"
                    >
                      <Play className="h-4 w-4 fill-current" strokeWidth={2.2} />
                      {heroGame.is_installed ? 'Jogar Agora' : 'Iniciar via Steam'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectGame(heroGame.id)}
                    className="console-btn-secondary flex items-center gap-2 rounded-lg px-5 py-3 text-sm"
                  >
                    <Info className="h-4 w-4" strokeWidth={2} />
                    Detalhes
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =================================================================
          TRILHO 1: PRONTOS PARA JOGAR (Carrossel 2:3 + Crossfade no Hero!)
          ================================================================= */}
      {installedGames.length > 0 && (
        <HorizontalRail
          title={`Prontos para Jogar (${installedGames.length})`}
          icon={<HardDrive className="h-4 w-4 text-emerald-400" strokeWidth={2.2} />}
        >
          {installedGames.map((g) => (
            <div
              key={g.id}
              onMouseEnter={() => setHoveredHeroGame(g)}
              onFocus={() => setHoveredHeroGame(g)}
              className="w-[172px] sm:w-[186px] shrink-0"
            >
              <GamePosterCard game={g} onSelect={onSelectGame} />
            </div>
          ))}
        </HorizontalRail>
      )}

      {/* =================================================================
          TRILHO 2: JOGADOS RECENTEMENTE (Carrossel Horizontal 2:3)
          ================================================================= */}
      {stats.recent_games.length > 0 && (
        <HorizontalRail
          title="Jogados Recentemente"
          icon={<Clock className="h-4 w-4 text-slate-300" strokeWidth={2.2} />}
          actionLabel={`Biblioteca (${stats.total_games})`}
          onAction={onOpenLibrary}
        >
          {stats.recent_games.map((g) => (
            <div
              key={g.id}
              onMouseEnter={() => setHoveredHeroGame(g)}
              className="w-[172px] sm:w-[186px] shrink-0"
            >
              <GamePosterCard game={g} onSelect={onSelectGame} />
            </div>
          ))}
        </HorizontalRail>
      )}

      {/* =================================================================
          TRILHO 3: RUMO AOS 100% (Mais próximos da Platina)
          ================================================================= */}
      {almostPlatinum.length > 0 && (
        <HorizontalRail
          title="Rumo aos 100%"
          icon={<Flame className="h-4 w-4 text-amber-300" strokeWidth={2.2} />}
        >
          {almostPlatinum.map((g) => (
            <div key={g.id} className="w-[172px] sm:w-[186px] shrink-0">
              <GamePosterCard game={g} onSelect={onSelectGame} />
            </div>
          ))}
        </HorizontalRail>
      )}

      {/* =================================================================
          BANNER HORIZONTAL LIMPO: O QUE JOGAR HOJE? (Roleta do Backlog)
          ================================================================= */}
      {pickedGame && (
        <section className="px-6 sm:px-12">
          <div className="relative overflow-hidden rounded-xl py-8 px-7 sm:px-10">
            {pickedGame.cover_api_url && (
              <img
                src={resolveCoverUrl(pickedGame.cover_api_url)}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-2xl scale-125"
              />
            )}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(95deg, rgba(16,16,20,0.88) 0%, rgba(16,16,20,0.68) 55%, ${
                  pickedGame.dominant_color || '#6366f1'
                }33 100%)`,
              }}
            />

            <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
              <div className="flex items-center gap-5 min-w-0">
                <div
                  onClick={() => onSelectGame(pickedGame.id)}
                  className="console-card-focus h-24 w-16 shrink-0 overflow-hidden rounded-md bg-[#0a0a0d] cursor-pointer shadow-xl"
                >
                  {pickedGame.cover_api_url && (
                    <img
                      src={resolveCoverUrl(pickedGame.cover_api_url)}
                      alt={pickedGame.title}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                    <Dices className="h-3.5 w-3.5 text-white/80" strokeWidth={2.2} />
                    O que jogar hoje?
                  </span>
                  <h3
                    onClick={() => onSelectGame(pickedGame.id)}
                    className="font-display truncate text-2xl font-extrabold text-white cursor-pointer hover:underline"
                  >
                    {pickedGame.title}
                  </h3>
                  <p className="text-xs text-slate-300">
                    {pickedGame.platform_label} •{' '}
                    <span className="font-numeric">{pickedGame.playtime_hours}h</span>
                    {pickedGame.is_installed ? ' • Instalado no PC' : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {pickedGame.launch_uri && (
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(pickedGame.launch_uri)}
                    className="console-btn-primary flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" strokeWidth={2.2} />
                    Jogar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectGame(pickedGame.id)}
                  className="console-btn-secondary rounded-lg px-4 py-2.5 text-xs"
                >
                  Detalhes
                </button>
                <button
                  type="button"
                  onClick={spinRoulette}
                  className="console-btn-secondary flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs"
                >
                  <Dices className="h-3.5 w-3.5" strokeWidth={2} />
                  Sortear outro
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

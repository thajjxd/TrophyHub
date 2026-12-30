import React from 'react';
import { HardDrive, Heart, Play, Trophy } from 'lucide-react';
import type { Game } from '../types';
import { openExternalUrl } from '../api';
import { getGamePosterUrl } from '../steamAssets';

interface GamePosterCardProps {
  game: Game;
  onSelect: (gameId: number) => void;
}

const STATUS_LABELS: Record<string, string> = {
  playing: 'Jogando',
  backlog: 'Na Fila',
  completed: 'Zerado',
  platinum: 'Platinado',
  dropped: 'Pausado',
};

export const GamePosterCard: React.FC<GamePosterCardProps> = React.memo(({ game, onSelect }) => {
  const coverSrc = getGamePosterUrl(game);
  const accent = game.dominant_color || '#ffffff';

  const handleQuickPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (game.launch_uri) {
      void openExternalUrl(game.launch_uri);
    }
  };

  return (
    <div
      onClick={() => onSelect(game.id)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(game.id);
        }
      }}
      className="poster-card-virtual group relative flex flex-col cursor-pointer focus:outline-none"
    >
      {/* Arte vertical 2:3 limpa com sensação tátil de Console (scale + anel branco sutil) */}
      <div className="console-card-focus relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#0a0a0d] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.85)]">
        {coverSrc ? (
          <img
            src={coverSrc}
            alt={game.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="flex h-full w-full flex-col items-center justify-center p-4 text-center"
            style={{
              background: `radial-gradient(circle at 50% 25%, ${accent}38, #060608 82%)`,
            }}
          >
            <span className="font-display text-2xl font-extrabold text-white/85">
              {game.title.slice(0, 2).toUpperCase()}
            </span>
            <span className="mt-2 line-clamp-2 text-xs text-slate-300">{game.title}</span>
          </div>
        )}

        {/* Vinheta cinematográfica inferior */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#060608]/90 via-[#060608]/35 to-transparent" />

        {/* Indicadores minimalistas em vidro fosco escuro */}
        <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-1">
          <span className="console-glass rounded px-2 py-0.5 text-[10px] font-medium text-white/90">
            {game.platform_label}
          </span>

          <div className="flex items-center gap-1">
            {game.is_favorite && (
              <span
                title="Favorito"
                className="console-glass flex h-5 w-5 items-center justify-center rounded text-rose-300"
              >
                <Heart className="h-3 w-3 fill-current" strokeWidth={2} />
              </span>
            )}
            {game.is_installed && (
              <span
                title="Instalado neste PC"
                className="console-glass flex h-5 w-5 items-center justify-center rounded text-emerald-300"
              >
                <HardDrive className="h-3 w-3" strokeWidth={2.2} />
              </span>
            )}
            {game.is_platinum && (
              <span
                title="Platinado (100%)"
                className="console-glass font-numeric flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
              >
                <Trophy className="h-2.5 w-2.5" strokeWidth={2.2} />
                100%
              </span>
            )}
          </div>
        </div>

        {/* Botão Jogar branco de alto contraste no hover */}
        {game.launch_uri && (
          <button
            type="button"
            onClick={handleQuickPlay}
            title={game.is_installed ? `Jogar ${game.title}` : `Abrir ${game.title} na Steam`}
            className="console-btn-primary absolute right-2.5 bottom-3 flex h-8 w-8 items-center justify-center rounded-md opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"
          >
            <Play className="h-3.5 w-3.5 fill-current ml-0.5" strokeWidth={2} />
          </button>
        )}

        {/* Linha discreta de progresso (3px) integrada na base */}
        {(game.progress_pct > 0 || game.total_achievements > 0) && (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.max(0, game.progress_pct))}%`,
                backgroundColor: game.is_platinum ? '#fbbf24' : '#ffffff',
              }}
            />
          </div>
        )}
      </div>

      {/* Título e números monoespaçados tabulares */}
      <div className="flex flex-col gap-0.5 pt-2.5 px-0.5">
        <h3 className="truncate text-[13px] font-semibold text-slate-100 group-hover:text-white transition-colors">
          {game.title}
        </h3>

        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className={game.playtime_hours > 0 ? 'font-numeric' : ''}>
            {game.playtime_hours > 0
              ? `${game.playtime_hours}h`
              : STATUS_LABELS[game.play_status] || 'Na Fila'}
          </span>

          {game.total_achievements > 0 ? (
            <span
              className={`font-numeric ${
                game.is_platinum ? 'font-semibold text-amber-300' : 'text-slate-300/80'
              }`}
            >
              {game.unlocked_achievements}/{game.total_achievements}
            </span>
          ) : game.progress_pct > 0 ? (
            <span
              className={`font-numeric ${
                game.is_platinum ? 'font-semibold text-amber-300' : 'text-slate-300/80'
              }`}
            >
              {Math.round(game.progress_pct)}%
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
});

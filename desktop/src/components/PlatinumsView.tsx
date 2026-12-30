import React, { useMemo } from 'react';
import { Flame, Sparkles, Trophy } from 'lucide-react';
import type { Game } from '../types';
import { GamePosterCard } from './GamePosterCard';

interface PlatinumsViewProps {
  games: Game[];
  onSelectGame: (gameId: number) => void;
}

export const PlatinumsView: React.FC<PlatinumsViewProps> = ({ games, onSelectGame }) => {
  const platinums = useMemo(() => games.filter((g) => g.is_platinum), [games]);

  const almostThere = useMemo(
    () =>
      games
        .filter((g) => !g.is_platinum && g.progress_pct >= 45)
        .sort((a, b) => b.progress_pct - a.progress_pct)
        .slice(0, 12),
    [games]
  );

  return (
    <div className="space-y-8 pb-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-white">
            <Trophy className="h-6 w-6 text-amber-400" />
            Galeria de Platinas
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Seus jogos 100% concluídos e os próximos candidatos à platina.
          </p>
        </div>
      </div>

      {/* Estante 100% Platinados */}
      <section className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Concluídos 100% ({platinums.length})</span>
        </div>

        {platinums.length === 0 ? (
          <div className="glass-surface rounded-xl p-10 text-center">
            <Trophy className="mx-auto h-8 w-8 text-amber-400/75 mb-2" strokeWidth={2} />
            <p className="text-sm font-medium text-slate-200">
              Sua estante de platinas está pronta para o primeiro troféu 100%.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Abra qualquer jogo para marcar conquistas em foco ou definir o status como Platinado.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {platinums.map((g) => (
              <GamePosterCard key={g.id} game={g} onSelect={onSelectGame} />
            ))}
          </div>
        )}
      </section>

      {/* Quase Lá (>= 45% de progresso) */}
      {almostThere.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
            <Flame className="h-3.5 w-3.5 text-indigo-400" />
            <span>Quase Lá — Rumo aos 100%</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {almostThere.map((g) => (
              <GamePosterCard key={g.id} game={g} onSelect={onSelectGame} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

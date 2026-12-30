import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Search, Trophy, X } from 'lucide-react';
import type { Game } from '../types';
import { openExternalUrl, resolveCoverUrl } from '../api';

interface CommandPaletteModalProps {
  open: boolean;
  games: Game[];
  onClose: () => void;
  onSelectGame: (gameId: number) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  games,
  onClose,
  onSelectGame,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return games.slice(0, 8);
    return games
      .filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          g.platform_label.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [games, query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'Enter' && matches.length > 0) {
      onSelectGame(matches[0].id);
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-md pt-24 px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="console-glass w-full max-w-xl overflow-hidden rounded-xl shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para jogo ou iniciar agora..."
            className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {matches.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Nenhum jogo encontrado para "{query}".
            </p>
          ) : (
            matches.map((g) => {
              const cover = resolveCoverUrl(g.cover_api_url);
              return (
                <div
                  key={g.id}
                  onClick={() => {
                    onSelectGame(g.id);
                    onClose();
                  }}
                  className="group flex items-center justify-between rounded-xl px-3 py-2 hover:bg-white/[0.07] cursor-pointer transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-7 shrink-0 overflow-hidden rounded-md bg-slate-800 border border-white/10">
                      {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-100">
                          {g.title}
                        </span>
                        {g.is_platinum && (
                          <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {g.platform_label} • {g.playtime_hours}h
                        {g.total_achievements > 0 &&
                          ` • ${g.unlocked_achievements}/${g.total_achievements} conquistas`}
                      </p>
                    </div>
                  </div>

                  {g.launch_uri && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openExternalUrl(g.launch_uri);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 group-hover:opacity-100 transition"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Jogar
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

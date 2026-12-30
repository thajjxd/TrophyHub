import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Plus, Search, X } from 'lucide-react';
import type { Game } from '../types';
import { GamePosterCard } from './GamePosterCard';

export type LibraryFilterTab =
  | 'all'
  | 'favorites'
  | 'installed'
  | 'playing'
  | 'backlog'
  | 'completed'
  | 'platinum'
  | 'apps';

interface LibraryViewProps {
  games: Game[];
  activeTab: LibraryFilterTab;
  onChangeTab: (tab: LibraryFilterTab) => void;
  onSelectGame: (gameId: number) => void;
  onOpenAddModal: () => void;
}

type SortMode = 'recent' | 'hours' | 'progress' | 'az';

export const LibraryView: React.FC<LibraryViewProps> = ({
  games,
  activeTab,
  onChangeTab,
  onSelectGame,
  onOpenAddModal,
}) => {
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortMode>('recent');

  const platforms = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) {
      if (g.platform_label) set.add(g.platform_label);
    }
    return Array.from(set).sort();
  }, [games]);

  const appsCount = useMemo(() => games.filter((g) => Boolean(g.is_app)).length, [games]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();

    const list = games.filter((g) => {
      if (q && !g.title.toLowerCase().includes(q)) return false;
      if (platformFilter !== 'all' && g.platform_label !== platformFilter) return false;

      if (activeTab === 'apps') return Boolean(g.is_app);
      // Todas as abas de jogos ocultam aplicativos/utilitários (Wallpaper Engine, Soundpad, ShaderGlass, etc.)
      if (g.is_app) return false;

      if (activeTab === 'favorites') return g.is_favorite;
      if (activeTab === 'installed') return g.is_installed;
      if (activeTab === 'playing')
        return (
          g.play_status === 'playing' ||
          (g.status_category === 'em_andamento' &&
            g.playtime_minutes > 0 &&
            g.play_status !== 'dropped')
        );
      if (activeTab === 'backlog')
        return g.play_status === 'backlog' && g.playtime_minutes === 0 && !g.is_platinum;
      if (activeTab === 'completed') return g.play_status === 'completed' || g.is_platinum;
      if (activeTab === 'platinum') return g.is_platinum;
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'hours') {
      sorted.sort((a, b) => b.playtime_minutes - a.playtime_minutes);
    } else if (sortBy === 'progress') {
      sorted.sort((a, b) => {
        if (a.is_platinum !== b.is_platinum) return a.is_platinum ? -1 : 1;
        return b.progress_pct - a.progress_pct || b.playtime_minutes - a.playtime_minutes;
      });
    } else if (sortBy === 'az') {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      sorted.sort((a, b) => {
        const da = a.last_played_at || '';
        const db = b.last_played_at || '';
        if (da !== db) return db.localeCompare(da);
        return b.playtime_minutes - a.playtime_minutes;
      });
    }
    return sorted;
  }, [games, search, platformFilter, activeTab, sortBy]);

  const tabs: { id: LibraryFilterTab; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'favorites', label: 'Favoritos' },
    { id: 'installed', label: 'Instalados' },
    { id: 'playing', label: 'Jogando' },
    { id: 'backlog', label: 'Na Fila' },
    { id: 'completed', label: 'Zerados' },
    { id: 'platinum', label: '★ Platinados' },
    ...(appsCount > 0 ? [{ id: 'apps' as LibraryFilterTab, label: `Apps & Utilitários (${appsCount})` }] : []),
  ];

  return (
    <div className="space-y-5 pb-12">
      {/* Cabeçalho Limpo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-white">
            Biblioteca
          </h1>
          <span className="font-numeric text-xs font-medium text-slate-400">
            {filteredGames.length} {filteredGames.length === 1 ? 'jogo' : 'jogos'}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAddModal}
          className="console-btn-primary flex items-center gap-1.5 rounded-full px-4 py-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
          Adicionar Jogo
        </button>
      </div>

      {/* Barra Flutuante de Filtros em Vidro Fosco */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs transition ${
                activeTab === tab.id
                  ? 'bg-white text-[#060608] font-bold'
                  : 'console-glass text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-300"
              strokeWidth={2}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por nome..."
              className="w-full rounded-md bg-white/[0.06] backdrop-blur-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-slate-400 focus:bg-white/[0.10] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
          </div>

          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="rounded-md bg-white/[0.06] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none [&>option]:bg-[#0e111a]"
          >
            <option value="all">Todas Plataformas</option>
            {platforms.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="relative flex items-center">
            <ArrowUpDown
              className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-300"
              strokeWidth={2}
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMode)}
              className="rounded-md bg-white/[0.06] pl-7 pr-2.5 py-1.5 text-xs text-slate-200 focus:outline-none [&>option]:bg-[#0e111a]"
            >
              <option value="recent">Recentes</option>
              <option value="hours">Mais Jogados</option>
              <option value="progress">Maior Progresso</option>
              <option value="az">Ordem A–Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grid de Posters */}
      {filteredGames.length === 0 ? (
        <div className="glass-surface rounded-xl py-16 text-center">
          <p className="text-sm font-medium text-slate-200">
            Nenhum jogo encontrado nesta coleção.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Experimente limpar a busca ou escolher outro filtro acima.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-4">
          {filteredGames.map((game) => (
            <GamePosterCard key={game.id} game={game} onSelect={onSelectGame} />
          ))}
        </div>
      )}
    </div>
  );
};

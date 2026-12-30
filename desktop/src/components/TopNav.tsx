import React, { useEffect, useRef, useState } from 'react';
import {
  Blocks,
  ChevronDown,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trophy,
  User,
} from 'lucide-react';
import type { SyncState, UserProfile } from '../types';
import { resolveCoverUrl } from '../api';

export type NavRoute =
  | 'home'
  | 'library'
  | 'platinums'
  | 'profile'
  | 'deals'
  | 'releases'
  | 'wishlist'
  | 'connections';

interface TopNavProps {
  activeRoute: NavRoute;
  selectedGameId: number | null;
  selectedStoreAppId: number | null;
  isScrolled: boolean;
  profile: UserProfile;
  wishlistCount: number;
  sync: SyncState;
  steamConnected: boolean;
  onNavigate: (route: NavRoute) => void;
  onOpenSearch: () => void;
  onOpenAddModal: () => void;
  onTriggerSync: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeRoute,
  selectedGameId,
  selectedStoreAppId,
  isScrolled,
  profile,
  wishlistCount,
  sync,
  steamConnected,
  onNavigate,
  onOpenSearch,
  onOpenAddModal,
  onTriggerSync,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const avatarSrc = resolveCoverUrl(profile.avatar_url);
  const noDetailOpen = selectedGameId === null && selectedStoreAppId === null;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const navLinks: { id: NavRoute; label: string; count?: number }[] = [
    { id: 'home', label: 'Início' },
    { id: 'library', label: 'Biblioteca' },
    { id: 'platinums', label: 'Platinas' },
    { id: 'deals', label: 'Promoções' },
    { id: 'releases', label: 'Lançamentos' },
    { id: 'wishlist', label: 'Desejos', count: wishlistCount > 0 ? wishlistCount : undefined },
  ];

  return (
    <header
      className={`app-drag-region fixed top-0 inset-x-0 z-30 h-16 flex items-center justify-between pl-6 sm:pl-10 pr-[164px] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isScrolled
          ? 'bg-[rgba(6,6,8,0.72)] backdrop-blur-[22px]'
          : 'bg-transparent'
      }`}
    >
      {/* Esquerda: Logo discreto + Links limpos estilo Apple TV+ / PS5 */}
      <div className="app-no-drag flex items-center gap-7">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="group flex items-center gap-2.5 focus:outline-none"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-[#060608] shadow-md transition-transform duration-300 group-hover:scale-105">
            <Trophy className="h-4 w-4" strokeWidth={2.4} />
          </div>
          <span className="font-display text-[15px] font-extrabold tracking-[-0.02em] text-white">
            TrophyHub
          </span>
        </button>

        <nav className="flex items-center gap-1">
          {navLinks.map((link) => {
            const isActive = noDetailOpen && activeRoute === link.id;
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => onNavigate(link.id)}
                className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] transition-all duration-200 ${
                  isActive
                    ? 'bg-white text-[#060608] font-bold shadow-[0_4px_20px_rgba(255,255,255,0.22)]'
                    : 'text-slate-300/90 hover:text-white hover:bg-white/[0.08] font-medium'
                }`}
              >
                <span>{link.label}</span>
                {link.count !== undefined && (
                  <span
                    className={`font-numeric text-[10px] ${
                      isActive ? 'text-[#060608]/80 font-bold' : 'text-amber-300'
                    }`}
                  >
                    {link.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Direita: Busca compacta, Sync, + Adicionar e Avatar com Dropdown */}
      <div className="app-no-drag flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          title="Buscar jogo (Ctrl + K)"
          className="console-glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.14] hover:text-white transition"
        >
          <Search className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span className="hidden lg:inline">Buscar</span>
        </button>

        {steamConnected && (
          <button
            type="button"
            disabled={sync.is_running}
            onClick={onTriggerSync}
            title={sync.is_running ? sync.message : 'Sincronizar Steam'}
            className="console-glass flex h-8 w-8 items-center justify-center rounded-full text-slate-200 hover:bg-white/[0.14] hover:text-white transition disabled:opacity-70"
          >
            {sync.is_running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.1} />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAddModal}
          title="Adicionar jogo manualmente"
          className="console-glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.14] transition"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
          <span className="hidden xl:inline">Adicionar</span>
        </button>

        {/* Avatar do Usuário + Dropdown em Vidro Fosco */}
        <div ref={menuRef} className="relative pl-1">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-white/[0.08] transition focus:outline-none"
          >
            <div className="h-8 w-8 overflow-hidden rounded-full bg-white/15 ring-1 ring-white/25 flex items-center justify-center text-xs font-bold text-white">
              {avatarSrc ? (
                <img src={avatarSrc} alt={profile.nickname} className="h-full w-full object-cover" />
              ) : (
                profile.nickname.slice(0, 2).toUpperCase()
              )}
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-300" strokeWidth={2.2} />
          </button>

          {menuOpen && (
            <div className="console-glass console-fade absolute right-0 mt-2.5 w-56 rounded-xl p-1.5 shadow-2xl">
              <div className="px-3 py-2 border-b border-white/[0.07]">
                <p className="truncate text-xs font-bold text-white">{profile.nickname}</p>
                <p className="truncate text-[11px] text-slate-400">{profile.title_badge}</p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate('profile');
                }}
                className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.10] hover:text-white transition"
              >
                <User className="h-4 w-4" strokeWidth={2} />
                Meu Perfil
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate('connections');
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.10] hover:text-white transition"
              >
                <Blocks className="h-4 w-4" strokeWidth={2} />
                Conexões & Backups
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

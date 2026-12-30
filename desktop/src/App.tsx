import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, RefreshCw, Trophy, X } from 'lucide-react';
import { api, resolveCoverUrl } from './api';
import type { AppUpdateState, BootstrapResponse, Game, UnlockEvent } from './types';
import { TopNav, type NavRoute } from './components/TopNav';
import { HomeLauncherView } from './components/HomeLauncherView';
import { LibraryView, type LibraryFilterTab } from './components/LibraryView';
import { PlatinumsView } from './components/PlatinumsView';
import { ProfileView } from './components/ProfileView';
import { DealsView } from './components/DealsView';
import { ReleasesView } from './components/ReleasesView';
import { WishlistView } from './components/WishlistView';
import { StoreGameDetailView } from './components/StoreGameDetailView';
import { GameDetailView } from './components/GameDetailView';
import { ConnectionsView } from './components/ConnectionsView';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { AddGameModal } from './components/AddGameModal';
import { OnboardingView } from './components/OnboardingView';

export const App: React.FC = () => {
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [activeRoute, setActiveRoute] = useState<NavRoute>('home');
  const [libraryTab, setLibraryTab] = useState<LibraryFilterTab>('all');
  const [selectedGameId, setSelectedGameId] = useState<number | null>(null);
  const [selectedStoreAppId, setSelectedStoreAppId] = useState<number | null>(null);
  const [storeAtmosphere, setStoreAtmosphere] = useState<{ color: string; backdrop: string }>({
    color: '#6366f1',
    backdrop: '',
  });
  const [homeHeroColor, setHomeHeroColor] = useState<string>('');
  const [isScrolled, setIsScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateState | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    const bridge = window.trophyhubDesktop;
    if (!bridge?.onUpdaterStatus) return;
    void bridge.updaterGetStatus?.().then((st) => {
      if (st && st.state !== 'idle' && st.state !== 'checking') {
        setUpdateInfo(st);
      }
    });
    return bridge.onUpdaterStatus((st) => {
      setUpdateInfo(st);
      if (st.state === 'available' || st.state === 'downloading' || st.state === 'downloaded') {
        setUpdateDismissed(false);
      }
    });
  }, []);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastVersionRef = useRef<number>(0);
  const lastUnlockIdRef = useRef<number>(0);
  const [unlockToast, setUnlockToast] = useState<UnlockEvent | null>(null);

  const loadBootstrap = useCallback(async () => {
    const res = await api.bootstrap();
    lastVersionRef.current = res.sync.data_version;
    const initialUnlocks = res.sync.recent_unlocks || [];
    if (lastUnlockIdRef.current === 0 && initialUnlocks.length > 0) {
      lastUnlockIdRef.current = initialUnlocks[initialUnlocks.length - 1].id;
    }
    if (!onboardingCheckedRef.current) {
      onboardingCheckedRef.current = true;
      const alreadyDone = window.localStorage.getItem('trophyhub_onboarding_done') === '1';
      if (
        !alreadyDone &&
        !res.cloud?.authenticated &&
        !res.steam.steam_id64 &&
        !res.psn?.connected &&
        res.games.length === 0
      ) {
        setShowOnboarding(true);
      }
    }
    setData(res);
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const timer = window.setInterval(async () => {
      try {
        const st = await api.syncStatus();
        setData((prev) => (prev ? { ...prev, sync: st } : prev));
        const unlocks = st.recent_unlocks || [];
        if (unlocks.length > 0) {
          const latest = unlocks[unlocks.length - 1];
          if (latest.id > lastUnlockIdRef.current) {
            lastUnlockIdRef.current = latest.id;
            setUnlockToast(latest);
            window.setTimeout(() => {
              setUnlockToast((curr) => (curr?.id === latest.id ? null : curr));
            }, 8000);
          }
        }
        if (st.data_version !== lastVersionRef.current) {
          await loadBootstrap();
        }
      } catch {
        // backend restarting
      }
    }, 1800);
    return () => window.clearInterval(timer);
  }, [loadBootstrap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Reseta scroll ao topo quando muda de rota ou abre jogo
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
      setIsScrolled(false);
    }
  }, [activeRoute, selectedGameId, selectedStoreAppId]);

  const selectedGame = useMemo(
    () => data?.games.find((g) => g.id === selectedGameId),
    [data?.games, selectedGameId]
  );

  const favoriteGames = useMemo(
    () => data?.games.filter((g) => g.is_favorite) || [],
    [data?.games]
  );

  const wishlistAppIdSet = useMemo(
    () => new Set<number>(data?.wishlist_appids || []),
    [data?.wishlist_appids]
  );

  // Ambient Glow sutil baseado na arte em destaque
  const atmosphere = useMemo(() => {
    if (!data) {
      return { color: '#6366f1', secondary: '#4f46e5', backdropImg: '' };
    }

    if (selectedStoreAppId !== null) {
      return {
        color: storeAtmosphere.color || '#6366f1',
        secondary: storeAtmosphere.color || '#6366f1',
        backdropImg: storeAtmosphere.backdrop,
      };
    }

    if (selectedGame) {
      return {
        color: selectedGame.dominant_color || '#6366f1',
        secondary: selectedGame.dominant_color || '#6366f1',
        backdropImg: '',
      };
    }

    if (activeRoute === 'profile') {
      const pColor =
        data.profile.accent_color ||
        favoriteGames[0]?.dominant_color ||
        data.stats.recent_games[0]?.dominant_color ||
        '#6366f1';
      return {
        color: pColor,
        secondary: data.profile.secondary_color || pColor,
        backdropImg: '',
      };
    }

    if (activeRoute === 'home') {
      const hero = data.stats.playing_games[0] || data.stats.recent_games[0];
      return {
        color: homeHeroColor || hero?.dominant_color || '#6366f1',
        secondary: hero?.dominant_color || '#4f46e5',
        backdropImg: '',
      };
    }

    if (activeRoute === 'deals') {
      return { color: '#10b981', secondary: '#0ea5e9', backdropImg: '' };
    }
    if (activeRoute === 'releases') {
      return { color: '#38bdf8', secondary: '#6366f1', backdropImg: '' };
    }
    if (activeRoute === 'wishlist') {
      return { color: '#f59e0b', secondary: '#6366f1', backdropImg: '' };
    }

    return {
      color: data.profile.accent_color || '#6366f1',
      secondary: '#4f46e5',
      backdropImg: '',
    };
  }, [data, selectedStoreAppId, storeAtmosphere, selectedGame, activeRoute, favoriteGames, homeHeroColor]);

  const handleOpenStoreApp = useCallback((appid: number) => {
    setSelectedGameId(null);
    setSelectedStoreAppId(appid);
  }, []);

  const handleStoreAtmosphere = useCallback((color: string, backdrop: string) => {
    setStoreAtmosphere({ color, backdrop });
  }, []);

  const handleGameUpdated = useCallback(
    (_updated: Game) => {
      void loadBootstrap();
    },
    [loadBootstrap]
  );

  const handleGameDeleted = useCallback(
    (_deletedId: number) => {
      setSelectedGameId(null);
      void loadBootstrap();
    },
    [loadBootstrap]
  );

  if (!data) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#060608] text-slate-300">
        <Loader2 className="h-6 w-6 animate-spin text-white/80" />
        <p className="text-xs text-slate-400">Iniciando TrophyHub...</p>
      </div>
    );
  }

  if (showOnboarding) {
    return (
      <OnboardingView
        cloud={data.cloud}
        steam={data.steam}
        psn={data.psn}
        onRefreshBootstrap={loadBootstrap}
        onFinish={() => {
          window.localStorage.setItem('trophyhub_onboarding_done', '1');
          setShowOnboarding(false);
        }}
      />
    );
  }

  const viewKey =
    selectedStoreAppId !== null
      ? `store-${selectedStoreAppId}`
      : selectedGameId !== null
      ? `game-${selectedGameId}`
      : `route-${activeRoute}`;

  // Páginas com Hero Full-Bleed começam do topo (0px) passando por trás da TopNav transparente
  const isFullBleedTop =
    selectedGameId !== null ||
    activeRoute === 'home' ||
    activeRoute === 'profile';

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#060608] text-slate-100">
      {/* Ambient Glow dinâmico sutil no fundo obsidiana */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none">
        {atmosphere.backdropImg && (
          <img
            src={atmosphere.backdropImg}
            alt=""
            aria-hidden
            className="h-full w-full object-cover scale-125 blur-[95px] saturate-150 opacity-30 transition-all duration-700"
          />
        )}
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            background: `radial-gradient(ellipse 75% 50% at 22% 8%, ${atmosphere.color}36 0%, transparent 64%), radial-gradient(ellipse 60% 45% at 85% 92%, ${atmosphere.secondary}1c 0%, transparent 70%)`,
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#060608]/55 to-[#060608]" />
      </div>

      {/* Barra Superior Flutuante Estilo Apple TV+ / PS5 */}
      <TopNav
        activeRoute={activeRoute}
        selectedGameId={selectedGameId}
        selectedStoreAppId={selectedStoreAppId}
        isScrolled={isScrolled}
        profile={data.profile}
        wishlistCount={data.wishlist_appids?.length || 0}
        sync={data.sync}
        steamConnected={Boolean(data.steam.steam_id64)}
        onNavigate={(route) => {
          setSelectedGameId(null);
          setSelectedStoreAppId(null);
          if (route === 'library') setLibraryTab('all');
          setActiveRoute(route);
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenAddModal={() => setAddModalOpen(true)}
        onTriggerSync={async () => {
          await api.startSync();
          await loadBootstrap();
        }}
      />

      {/* Viewport Principal 100% Full-Bleed */}
      <main
        ref={scrollContainerRef}
        onScroll={(e) => setIsScrolled(e.currentTarget.scrollTop > 20)}
        className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden"
      >
        <div
          key={viewKey}
          className={`console-fade ${
            isFullBleedTop ? '' : 'pt-24 px-6 sm:px-12'
          }`}
        >
          {selectedStoreAppId !== null ? (
            <StoreGameDetailView
              appid={selectedStoreAppId}
              onBack={() => setSelectedStoreAppId(null)}
              onAtmosphereChange={handleStoreAtmosphere}
              onWishlistChanged={loadBootstrap}
              onOpenOwnedGame={(gid) => {
                setSelectedStoreAppId(null);
                setSelectedGameId(gid);
              }}
            />
          ) : selectedGameId !== null ? (
            <GameDetailView
              gameId={selectedGameId}
              initialGame={selectedGame}
              onBack={() => setSelectedGameId(null)}
              onGameUpdated={handleGameUpdated}
              onGameDeleted={handleGameDeleted}
            />
          ) : activeRoute === 'home' ? (
            <HomeLauncherView
              games={data.games}
              stats={data.stats}
              hasMockGames={data.has_mock_games}
              steamConnected={Boolean(data.steam.steam_id64)}
              onHeroColorChange={setHomeHeroColor}
              onSelectGame={(gid) => setSelectedGameId(gid)}
              onOpenLibrary={() => {
                setLibraryTab('all');
                setActiveRoute('library');
              }}
              onOpenConnections={() => setActiveRoute('connections')}
            />
          ) : activeRoute === 'library' ? (
            <LibraryView
              games={data.games}
              activeTab={libraryTab}
              onChangeTab={setLibraryTab}
              onSelectGame={(gid) => setSelectedGameId(gid)}
              onOpenAddModal={() => setAddModalOpen(true)}
            />
          ) : activeRoute === 'platinums' ? (
            <PlatinumsView
              games={data.games}
              onSelectGame={(gid) => setSelectedGameId(gid)}
            />
          ) : activeRoute === 'profile' ? (
            <ProfileView
              profile={data.profile}
              cloud={data.cloud}
              games={data.games}
              stats={data.stats}
              onSelectGame={(gid) => setSelectedGameId(gid)}
              onProfileUpdated={loadBootstrap}
            />
          ) : activeRoute === 'deals' ? (
            <DealsView
              wishlistAppIds={wishlistAppIdSet}
              onSelectStoreApp={handleOpenStoreApp}
              onWishlistChanged={loadBootstrap}
            />
          ) : activeRoute === 'releases' ? (
            <ReleasesView
              wishlistAppIds={wishlistAppIdSet}
              onSelectStoreApp={handleOpenStoreApp}
              onWishlistChanged={loadBootstrap}
            />
          ) : activeRoute === 'wishlist' ? (
            <WishlistView
              steamConnected={Boolean(data.steam.steam_id64)}
              onSelectStoreApp={handleOpenStoreApp}
              onWishlistChanged={loadBootstrap}
            />
          ) : (
            <ConnectionsView
              steam={data.steam}
              psn={data.psn}
              connectors={data.connectors}
              sync={data.sync}
              backupsCount={data.backups_count}
              hasMockGames={data.has_mock_games}
              onRefreshBootstrap={loadBootstrap}
            />
          )}
        </div>
      </main>

      <CommandPaletteModal
        open={searchOpen}
        games={data.games}
        onClose={() => setSearchOpen(false)}
        onSelectGame={(gid) => {
          setSelectedStoreAppId(null);
          setSelectedGameId(gid);
        }}
      />

      <AddGameModal
        open={addModalOpen}
        platforms={data.platforms}
        onClose={() => setAddModalOpen(false)}
        onCreated={(created) => {
          void loadBootstrap();
          setSelectedStoreAppId(null);
          setSelectedGameId(created.id);
        }}
      />

      {/* Popup In-App de Atualização Automática (Download -> Instala -> Reinicia) */}
      {updateInfo &&
        !updateDismissed &&
        (updateInfo.state === 'available' ||
          updateInfo.state === 'downloading' ||
          updateInfo.state === 'downloaded' ||
          updateInfo.state === 'error') && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
            <div className="console-glass w-full max-w-md rounded-2xl border border-white/15 p-6 space-y-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#060608]">
                    {updateInfo.state === 'downloading' ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : updateInfo.state === 'downloaded' ? (
                      <RefreshCw className="h-5 w-5 animate-spin" />
                    ) : (
                      <Download className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      {updateInfo.state === 'downloaded'
                        ? 'Instalando atualização...'
                        : updateInfo.state === 'downloading'
                          ? 'Baixando atualização...'
                          : updateInfo.state === 'error'
                            ? 'Erro na atualização'
                            : 'Nova atualização disponível!'}
                    </h3>
                    {updateInfo.version && (
                      <p className="font-numeric text-xs text-emerald-300">
                        TrophyHub v{updateInfo.version}
                      </p>
                    )}
                  </div>
                </div>
                {updateInfo.state !== 'downloading' && updateInfo.state !== 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => setUpdateDismissed(true)}
                    className="text-slate-400 hover:text-white transition"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {updateInfo.state === 'available' && (
                <p className="text-xs text-slate-300 leading-relaxed">
                  Uma nova versão do TrophyHub está pronta. Ao clicar em{' '}
                  <strong className="text-white">Atualizar Agora</strong>, o app vai baixar a
                  atualização, instalar e reiniciar automaticamente — mantendo todos os seus jogos e
                  contas salvos.
                </p>
              )}

              {updateInfo.state === 'downloading' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Baixando pacote diferencial...</span>
                    <span className="font-numeric font-bold text-white">
                      {updateInfo.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-white transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(2, updateInfo.percent))}%` }}
                    />
                  </div>
                </div>
              )}

              {updateInfo.state === 'downloaded' && (
                <p className="text-xs text-emerald-300">
                  Download concluído! Fechando o TrophyHub para instalar e reiniciar automaticamente...
                </p>
              )}

              {updateInfo.state === 'error' && (
                <p className="text-xs text-rose-300">
                  {updateInfo.message || 'Não foi possível concluir o download da atualização.'}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                {updateInfo.state === 'available' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setUpdateDismissed(true)}
                      className="console-btn-secondary rounded-xl px-4 py-2 text-xs"
                    >
                      Mais tarde
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.trophyhubDesktop?.updaterStartDownload?.()}
                      className="console-btn-primary flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Atualizar Agora
                    </button>
                  </>
                )}

                {updateInfo.state === 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => void window.trophyhubDesktop?.updaterInstallNow?.()}
                    className="console-btn-primary flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reiniciar e Instalar Agora
                  </button>
                )}

                {updateInfo.state === 'error' && (
                  <button
                    type="button"
                    onClick={() => setUpdateDismissed(true)}
                    className="console-btn-secondary rounded-xl px-4 py-2 text-xs"
                  >
                    Fechar
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

      {/* Toast estilo Console para novas conquistas/troféus detectados automaticamente */}
      {unlockToast && (
        <div className="fixed bottom-6 right-6 z-50 max-w-sm console-glass rounded-2xl p-4 shadow-2xl border border-amber-400/30">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                unlockToast.is_platinum
                  ? 'bg-amber-400/20 text-amber-300'
                  : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              <Trophy className="h-4 w-4" strokeWidth={2.2} />
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedStoreAppId(null);
                setSelectedGameId(unlockToast.game_id);
                setUnlockToast(null);
              }}
              className="flex-1 text-left min-w-0"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                {unlockToast.is_platinum
                  ? `★ Nova Platina (${unlockToast.platform_label})`
                  : `${unlockToast.new_count} nova(s) conquista(s) • ${unlockToast.platform_label}`}
              </p>
              <p className="text-xs font-bold text-white truncate mt-0.5">
                {unlockToast.game_title}
              </p>
              {unlockToast.names.length > 0 && (
                <p className="text-[11px] text-slate-300 truncate mt-0.5">
                  {unlockToast.names.join(', ')}
                </p>
              )}
            </button>
            <button
              type="button"
              onClick={() => setUnlockToast(null)}
              className="text-slate-400 hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;

import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  ExternalLink,
  Gamepad2,
  Loader2,
  Play,
  ShoppingCart,
  Sparkles,
  ThumbsUp,
  TrendingDown,
  X,
} from 'lucide-react';
import type { StoreAppDetail } from '../types';
import { api, openExternalUrl } from '../api';

interface StoreGameDetailViewProps {
  appid: number;
  onBack: () => void;
  onAtmosphereChange: (color: string, backdropUrl: string) => void;
  onWishlistChanged: () => Promise<void>;
  onOpenOwnedGame: (gameId: number) => void;
}

export const StoreGameDetailView: React.FC<StoreGameDetailViewProps> = ({
  appid,
  onBack,
  onAtmosphereChange,
  onWishlistChanged,
  onOpenOwnedGame,
}) => {
  const [app, setApp] = useState<StoreAppDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [inWishlist, setInWishlist] = useState(false);
  const [ownedGameId, setOwnedGameId] = useState<number | null>(null);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [wishlistFeedback, setWishlistFeedback] = useState('');

  const [activeShotIdx, setActiveShotIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [reqTab, setReqTab] = useState<'min' | 'rec'>('min');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setActiveShotIdx(0);
    setWishlistFeedback('');

    api
      .getStoreAppDetail(appid)
      .then((res) => {
        if (cancelled) return;
        setApp(res.app);
        setInWishlist(res.in_wishlist);
        setOwnedGameId(res.owned_game_id);
        onAtmosphereChange(
          res.app.dominant_color || '#6366f1',
          res.app.background_url || res.app.header_url
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [appid]);

  const handleToggleWishlist = async () => {
    if (!app || wishlistBusy) return;
    setWishlistBusy(true);
    setWishlistFeedback('');
    try {
      if (inWishlist) {
        const res = await api.removeFromWishlist(app.appid);
        setInWishlist(false);
        setWishlistFeedback(
          res.synced_to_steam
            ? 'Removido do TrophyHub e da Steam'
            : 'Removido do TrophyHub'
        );
      } else {
        const res = await api.addToWishlist(app.appid, {
          title: app.title,
          header_url: app.header_url,
          poster_url: app.poster_url,
          dominant_color: app.dominant_color,
          final_price: app.final_price,
          original_price: app.original_price,
          discount_pct: app.discount_pct,
          is_historical_low: app.is_historical_low,
        });
        setInWishlist(true);
        setWishlistFeedback(
          res.synced_to_steam
            ? 'Salvo no TrophyHub e na sua Wishlist da Steam!'
            : 'Salvo no TrophyHub (reconecte via Steam para sincronizar com sua Wishlist)'
        );
      }
      await onWishlistChanged();
    } finally {
      setWishlistBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="h-6 w-6 animate-spin text-white" />
        <p className="text-xs text-slate-400">Carregando página completa da Steam...</p>
      </div>
    );
  }

  if (!app) {
    return (
      <div className="space-y-4 py-12">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-md bg-white/10 px-3.5 py-2 text-xs text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar
        </button>
        <p className="text-sm text-slate-300">
          Não foi possível carregar os detalhes deste jogo no momento.
        </p>
      </div>
    );
  }

  const accent = app.dominant_color || '#6366f1';
  const shots = app.screenshots || [];
  const activeShot = shots[activeShotIdx]?.full || app.header_url;

  const metacriticColor =
    app.metacritic_score && app.metacritic_score >= 75
      ? 'bg-emerald-500 text-slate-950'
      : app.metacritic_score && app.metacritic_score >= 50
      ? 'bg-amber-400 text-slate-950'
      : 'bg-rose-500 text-white';

  return (
    <div className="space-y-8 pb-16">
      {/* Topo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-md bg-black/35 hover:bg-white/[0.14] backdrop-blur-xl px-3.5 py-1.5 text-xs font-medium text-white transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
          Voltar
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {ownedGameId !== null && (
            <button
              type="button"
              onClick={() => onOpenOwnedGame(ownedGameId)}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500/25 hover:bg-emerald-500/35 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 transition"
            >
              <Gamepad2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              Já está na sua Biblioteca — Abrir
            </button>
          )}

          <button
            type="button"
            disabled={wishlistBusy}
            onClick={() => void handleToggleWishlist()}
            className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold transition ${
              inWishlist
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'bg-white/[0.11] hover:bg-white/[0.20] text-white backdrop-blur-xl'
            }`}
          >
            {wishlistBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : inWishlist ? (
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            ) : (
              <Bookmark className="h-3.5 w-3.5" strokeWidth={2.2} />
            )}
            {inWishlist ? 'Na Lista de Desejos' : '+ Lista de Desejos'}
          </button>

          <button
            type="button"
            onClick={() => void openExternalUrl(app.steamdb_url)}
            className="flex items-center gap-1.5 rounded-md bg-black/35 hover:bg-white/[0.14] backdrop-blur-xl px-3 py-1.5 text-xs font-medium text-sky-300 transition"
          >
            <BarChart3 className="h-3.5 w-3.5" strokeWidth={2} />
            SteamDB
          </button>

          <button
            type="button"
            onClick={() => void openExternalUrl(app.store_url)}
            className="console-btn-primary flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs"
          >
            <ShoppingCart className="h-3.5 w-3.5" strokeWidth={2.2} />
            Ver na Steam
            <ExternalLink className="h-3 w-3" strokeWidth={2} />
          </button>
        </div>
      </div>

      {wishlistFeedback && (
        <p className="text-xs font-medium text-amber-200">{wishlistFeedback}</p>
      )}

      {/* Cabeçalho do Título + Gêneros */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {app.genres.map((g) => (
            <span
              key={g}
              className="rounded bg-white/[0.10] backdrop-blur-md px-2.5 py-0.5 font-medium text-slate-100"
            >
              {g}
            </span>
          ))}
          {app.release_date && (
            <span className="text-slate-300/80 pl-1">Lançamento: {app.release_date}</span>
          )}
        </div>
        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-[-0.025em] text-white">
          {app.title}
        </h1>
        {(app.developers.length > 0 || app.publishers.length > 0) && (
          <p className="text-xs text-slate-300/80">
            {app.developers.length > 0 && <>Desenvolvedor: <strong className="text-slate-100">{app.developers.join(', ')}</strong></>}
            {app.publishers.length > 0 && <>  •  Distribuidora: <strong className="text-slate-100">{app.publishers.join(', ')}</strong></>}
          </p>
        )}
      </div>

      {/* Layout Principal Estilo Steam: Galeria HD (Esquerda) + Compra / Avaliações / Metacritic (Direita) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Coluna Esquerda (7 cols): Galeria de Screenshots HD */}
        <div className="lg:col-span-7 space-y-3">
          <div className="console-card-focus group relative aspect-video w-full overflow-hidden rounded-lg bg-[#0a0a0d] shadow-2xl">
            {activeShot && (
              <img
                src={activeShot}
                alt={app.title}
                onClick={() => setLightboxOpen(true)}
                className="h-full w-full object-cover cursor-zoom-in transition duration-300"
              />
            )}

            {shots.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveShotIdx((i) => (i - 1 + shots.length) % shots.length)
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md bg-black/60 hover:bg-black/85 backdrop-blur-md text-white opacity-0 group-hover:opacity-100 transition"
                >
                  <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveShotIdx((i) => (i + 1) % shots.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md bg-black/60 hover:bg-black/85 backdrop-blur-md text-white opacity-0 group-hover:opacity-100 transition"
                >
                  <ChevronRight className="h-5 w-5" strokeWidth={2.2} />
                </button>
              </>
            )}
          </div>

          {/* Miniaturas das Screenshots + Atalho de Trailer */}
          {shots.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {shots.map((s, idx) => (
                <button
                  key={s.id || idx}
                  type="button"
                  onClick={() => setActiveShotIdx(idx)}
                  className={`relative h-14 w-24 shrink-0 overflow-hidden rounded transition ${
                    activeShotIdx === idx
                      ? 'ring-2 ring-white opacity-100'
                      : 'opacity-55 hover:opacity-90'
                  }`}
                >
                  <img src={s.thumb} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {/* Trailers disponíveis (abre stream/loja) */}
          {app.movies.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {app.movies.slice(0, 2).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void openExternalUrl(m.mp4_url || app.store_url)}
                  className="flex items-center gap-2 rounded-md bg-white/[0.07] hover:bg-white/[0.15] px-3 py-1.5 text-xs text-slate-200 transition"
                >
                  <Play className="h-3.5 w-3.5 fill-current text-sky-400" />
                  <span className="truncate max-w-[220px]">Assistir Trailer: {m.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Coluna Direita (5 cols): Resumo, Preço BR, Avaliações Recentes/Gerais e Metacritic */}
        <div className="lg:col-span-5 space-y-5">
          {app.header_url && (
            <img
              src={app.header_url}
              alt={app.title}
              className="w-full rounded-lg shadow-xl object-cover aspect-[460/215]"
            />
          )}

          {app.short_description && (
            <p className="text-xs leading-relaxed text-slate-200/95">
              {app.short_description}
            </p>
          )}

          {/* Preço no Brasil + Menor Preço Histórico BR */}
          <div className="glass-surface rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {app.discount_pct > 0 && (
                  <span className="font-numeric rounded bg-emerald-400 px-2.5 py-1 text-sm font-bold text-[#060608]">
                    -{app.discount_pct}%
                  </span>
                )}
                <div>
                  {app.original_price && app.discount_pct > 0 && (
                    <p className="font-numeric text-xs text-slate-400 line-through">
                      {app.original_price}
                    </p>
                  )}
                  <p className="font-numeric text-2xl font-bold text-white">
                    {app.final_price || (app.coming_soon ? 'Em breve' : 'Indisponível')}
                  </p>
                </div>
              </div>

              {app.is_historical_low && (
                <span className="flex items-center gap-1 rounded bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950">
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={2.2} />
                  Menor Preço BR
                </span>
              )}
            </div>

            {app.historical_low_brl && (
              <p className="flex items-center gap-1.5 text-xs text-slate-300">
                <TrendingDown className="h-3.5 w-3.5 text-emerald-400 shrink-0" strokeWidth={2.2} />
                Menor registro no Brasil:{' '}
                <strong className="text-emerald-300">{app.historical_low_brl}</strong>
                {app.historical_low_date ? ` (${app.historical_low_date})` : ''}
              </p>
            )}
          </div>

          {/* Avaliações Recentes (Destaque) + Gerais + Metacritic */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {app.recent_reviews && (
              <div className="glass-surface rounded-lg p-3.5 space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Análises Recentes (30 dias)
                </p>
                <div className="flex items-center gap-2">
                  <ThumbsUp className="h-4 w-4 text-sky-400" strokeWidth={2.2} />
                  <span className="text-base font-bold text-white">
                    {app.recent_reviews.percent}%
                  </span>
                  <span className="text-xs text-sky-300 truncate">
                    {app.recent_reviews.label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {app.recent_reviews.total.toLocaleString('pt-BR')} análises recentes
                </p>
              </div>
            )}

            {app.overall_reviews && (
              <div className="glass-surface rounded-lg p-3.5 space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Todas as Análises
                </p>
                <div className="flex items-center gap-2">
                  <ThumbsUp className="h-4 w-4 text-emerald-400" strokeWidth={2.2} />
                  <span className="text-base font-bold text-white">
                    {app.overall_reviews.percent}%
                  </span>
                  <span className="text-xs text-emerald-300 truncate">
                    {app.overall_reviews.label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {app.overall_reviews.total.toLocaleString('pt-BR')} análises totais
                </p>
              </div>
            )}
          </div>

          {/* Metacritic + Recursos */}
          <div className="flex flex-wrap items-center gap-3">
            {app.metacritic_score !== null && (
              <button
                type="button"
                onClick={() => app.metacritic_url && void openExternalUrl(app.metacritic_url)}
                className="flex items-center gap-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] px-3 py-2 transition"
              >
                <span className={`rounded px-2 py-0.5 text-sm font-bold ${metacriticColor}`}>
                  {app.metacritic_score}
                </span>
                <span className="text-xs font-semibold text-white">Metacritic</span>
              </button>
            )}

            <div className="flex flex-wrap gap-1.5">
              {app.categories.slice(0, 5).map((cat) => (
                <span
                  key={cat}
                  className="rounded bg-white/[0.06] px-2 py-1 text-[11px] text-slate-200"
                >
                  {cat}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Sobre o Jogo + Requisitos de Sistema (PC) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-2">
        {app.about_the_game && (
          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Sobre este Jogo
            </h2>
            <p className="whitespace-pre-line text-xs leading-relaxed text-slate-200/90">
              {app.about_the_game}
            </p>
          </div>
        )}

        {(app.pc_requirements.minimum || app.pc_requirements.recommended) && (
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-300">
                <Cpu className="h-4 w-4 text-sky-400" strokeWidth={2} />
                Requisitos de Sistema (PC)
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setReqTab('min')}
                  className={`rounded px-2.5 py-1 text-[11px] transition ${
                    reqTab === 'min'
                      ? 'bg-white/[0.15] text-white font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Mínimos
                </button>
                {app.pc_requirements.recommended && (
                  <button
                    type="button"
                    onClick={() => setReqTab('rec')}
                    className={`rounded px-2.5 py-1 text-[11px] transition ${
                      reqTab === 'rec'
                        ? 'bg-white/[0.15] text-white font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Recomendados
                  </button>
                )}
              </div>
            </div>

            <div className="glass-surface rounded-lg p-4">
              <p className="whitespace-pre-line text-xs leading-relaxed text-slate-300">
                {reqTab === 'min'
                  ? app.pc_requirements.minimum
                  : app.pc_requirements.recommended}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Lightbox Fullscreen de Screenshot */}
      {lightboxOpen && activeShot && (
        <div
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl p-6"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-6 top-6 rounded-md bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={activeShot}
            alt={app.title}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[92vw] rounded-lg shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};

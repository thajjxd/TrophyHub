import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  CalendarDays,
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import type { ReleaseCalendarDay, ReleaseCalendarResponse, ReleaseGameItem } from '../types';
import { api, openExternalUrl } from '../api';

type ReleaseTab = 'upcoming' | 'recent' | 'tba';

interface ReleasesViewProps {
  wishlistAppIds: Set<number>;
  onSelectStoreApp: (appid: number) => void;
  onWishlistChanged: () => Promise<void>;
}

export const ReleasesView: React.FC<ReleasesViewProps> = ({
  wishlistAppIds,
  onSelectStoreApp,
  onWishlistChanged,
}) => {
  const [calendar, setCalendar] = useState<ReleaseCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<ReleaseTab>('upcoming');

  const loadReleases = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getStoreReleases(force);
      setCalendar(res);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadReleases(false);
  }, []);

  const handleQuickWishlist = async (e: React.MouseEvent, g: ReleaseGameItem) => {
    e.stopPropagation();
    if (wishlistAppIds.has(g.appid)) {
      await api.removeFromWishlist(g.appid);
    } else {
      await api.addToWishlist(g.appid, {
        title: g.title,
        header_url: g.header_url,
        poster_url: g.poster_url,
        final_price: g.price,
        discount_pct: g.discount_pct,
      });
    }
    await onWishlistChanged();
  };

  const daysToRender: ReleaseCalendarDay[] =
    tab === 'upcoming'
      ? calendar?.upcoming_days || []
      : tab === 'recent'
      ? calendar?.recent_days || []
      : [];

  return (
    <div className="space-y-7 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-white">
            <CalendarDays className="h-6 w-6 text-sky-400" strokeWidth={2} />
            Calendário de Lançamentos
          </h1>
          <p className="mt-1 text-xs text-slate-300/80">
            Filtrado por wishlists e relevância (grandes lançamentos + indies de destaque). Clique em qualquer jogo para ver a página completa.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openExternalUrl('https://www.releases.com/l/PC_Games')}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.13] px-3 py-2 text-xs font-medium text-slate-200 transition"
          >
            Releases.com
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadReleases(true)}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.09] hover:bg-white/[0.16] px-3.5 py-2 text-xs font-medium text-white transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
            {refreshing ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ['upcoming', 'Próximos Lançamentos'],
            ['recent', 'Lançamentos Recentes'],
            ['tba', 'Mais Aguardados (Em Breve)'],
          ] as [ReleaseTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-md px-3.5 py-1.5 text-xs transition ${
              tab === key
                ? 'bg-white/[0.15] text-white font-semibold'
                : 'text-slate-300/80 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-300">
          <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
          <p className="text-xs text-slate-400">
            Filtrando os lançamentos mais relevantes da Steam...
          </p>
        </div>
      ) : tab === 'tba' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {(calendar?.tba_games || []).map((g) => {
            const wished = wishlistAppIds.has(g.appid);
            return (
              <div
                key={g.appid}
                onClick={() => onSelectStoreApp(g.appid)}
                className="group flex flex-col gap-2 cursor-pointer transition-transform hover:-translate-y-1"
              >
                <div className="relative aspect-[460/215] w-full overflow-hidden rounded-lg bg-[#0d1018] shadow-lg">
                  {g.header_url && (
                    <img
                      src={g.header_url}
                      alt={g.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  )}
                  <span className="absolute left-2.5 top-2.5 flex items-center gap-1 rounded bg-black/65 backdrop-blur-md px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                    <Sparkles className="h-3 w-3" strokeWidth={2} />
                    {g.date_label}
                  </span>
                </div>
                <div className="space-y-1 px-0.5">
                  <h3 className="truncate text-sm font-semibold text-white group-hover:underline">
                    {g.title}
                  </h3>
                  {g.developer && (
                    <p className="truncate text-[11px] text-slate-400">{g.developer}</p>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(e) => void handleQuickWishlist(e, g)}
                      className={`flex-1 flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition ${
                        wished
                          ? 'bg-amber-400 text-slate-950 font-semibold'
                          : 'bg-white/[0.08] hover:bg-white/[0.15] text-white'
                      }`}
                    >
                      {wished ? (
                        <>
                          <Check className="h-3 w-3" strokeWidth={2.4} />
                          Na Wishlist
                        </>
                      ) : (
                        <>
                          <Bookmark className="h-3 w-3" strokeWidth={2} />
                          Desejos
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : daysToRender.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-400">
          Nenhum lançamento relevante encontrado para este período.
        </div>
      ) : (
        <div className="space-y-8">
          {daysToRender.map((day) => (
            <div key={day.date_iso} className="flex flex-col md:flex-row gap-5 items-start">
              <div className="w-24 shrink-0 pt-1">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-numeric text-3xl font-bold leading-none ${
                      day.is_today ? 'text-white' : 'text-white/90'
                    }`}
                  >
                    {day.day_number}
                  </span>
                  <span className="font-numeric text-xs font-semibold uppercase tracking-wider text-slate-300">
                    {day.month_short}
                  </span>
                </div>
                <p className="font-numeric mt-1 text-[11px] text-slate-400">
                  {day.is_today ? 'Hoje' : `${day.weekday} • ${day.year}`}
                </p>
              </div>

              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 w-full">
                {day.games.map((g) => {
                  const wished = wishlistAppIds.has(g.appid);
                  return (
                    <div
                      key={g.appid}
                      onClick={() => onSelectStoreApp(g.appid)}
                      className="group flex flex-col gap-2 cursor-pointer transition-transform hover:-translate-y-0.5"
                    >
                      <div className="console-card-focus relative aspect-[460/215] w-full overflow-hidden rounded-lg bg-[#0a0a0d] shadow-xl">
                        {g.header_url && (
                          <img
                            src={g.header_url}
                            alt={g.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {g.review_percent !== null && g.review_percent > 0 && (
                          <span className="console-glass font-numeric absolute right-2 bottom-2 flex items-center gap-1 rounded px-2 py-0.5 text-[10px] text-white">
                            <ThumbsUp className="h-2.5 w-2.5 text-sky-400" strokeWidth={2.2} />
                            {g.review_percent}%
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 px-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-sm font-semibold text-white group-hover:underline">
                            {g.title}
                          </h3>
                          {g.price && (
                            <span className="shrink-0 text-xs font-semibold text-emerald-300">
                              {g.price}
                            </span>
                          )}
                        </div>

                        {g.developer && (
                          <p className="truncate text-[11px] text-slate-400">{g.developer}</p>
                        )}

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={(e) => void handleQuickWishlist(e, g)}
                            className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                              wished
                                ? 'bg-amber-400 text-slate-950 font-semibold'
                                : 'bg-white/[0.08] hover:bg-white/[0.15] text-white'
                            }`}
                          >
                            {wished ? (
                              <>
                                <Check className="h-3 w-3" strokeWidth={2.4} />
                                Na Wishlist
                              </>
                            ) : (
                              <>
                                <Bookmark className="h-3 w-3" strokeWidth={2} />
                                Desejos
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openExternalUrl(g.store_url);
                            }}
                            className="flex items-center gap-1 rounded-md bg-white/[0.04] hover:bg-white/[0.12] px-2.5 py-1 text-[11px] text-slate-300 transition"
                          >
                            Steam <ExternalLink className="h-3 w-3" strokeWidth={2} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

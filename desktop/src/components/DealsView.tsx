import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Check,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  ThumbsUp,
  TrendingDown,
} from 'lucide-react';
import type { StoreDeal } from '../types';
import { api, openExternalUrl } from '../api';

type DealFilter = 'all' | 'high_discount' | 'historical_low' | 'under_50';

interface DealsViewProps {
  wishlistAppIds: Set<number>;
  onSelectStoreApp: (appid: number) => void;
  onWishlistChanged: () => Promise<void>;
}

export const DealsView: React.FC<DealsViewProps> = ({
  wishlistAppIds,
  onSelectStoreApp,
  onWishlistChanged,
}) => {
  const [deals, setDeals] = useState<StoreDeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<DealFilter>('all');
  const [search, setSearch] = useState('');

  const loadDeals = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getStoreDeals(force);
      setDeals(res.deals || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadDeals(false);
  }, []);

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deals.filter((d) => {
      if (q && !d.title.toLowerCase().includes(q)) return false;
      if (filter === 'high_discount') return d.discount_pct >= 50;
      if (filter === 'historical_low') return d.is_historical_low;
      if (filter === 'under_50') return d.final_price_cents > 0 && d.final_price_cents <= 5000;
      return true;
    });
  }, [deals, search, filter]);

  const handleQuickWishlist = async (e: React.MouseEvent, deal: StoreDeal) => {
    e.stopPropagation();
    if (wishlistAppIds.has(deal.appid)) {
      await api.removeFromWishlist(deal.appid);
    } else {
      await api.addToWishlist(deal.appid, {
        title: deal.title,
        header_url: deal.header_url,
        poster_url: deal.poster_url,
        final_price: deal.final_price,
        original_price: deal.original_price,
        discount_pct: deal.discount_pct,
        is_historical_low: deal.is_historical_low,
      });
    }
    await onWishlistChanged();
  };

  const filterTabs: { id: DealFilter; label: string }[] = [
    { id: 'all', label: 'Mais Vendidos' },
    { id: 'high_discount', label: '50%+ OFF' },
    { id: 'historical_low', label: 'Menor Preço BR' },
    { id: 'under_50', label: 'Até R$ 50' },
  ];

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-white">
            <Tag className="h-6 w-6 text-emerald-400" strokeWidth={2} />
            Promoções da Steam
          </h1>
          <p className="mt-1 text-xs text-slate-300/80">
            Clique em qualquer jogo para ver screenshots HD, avaliações recentes, Metacritic, requisitos e salvar na Lista de Desejos.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadDeals(true)}
          className="flex items-center gap-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.15] px-3.5 py-2 text-xs font-medium text-white transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
          {refreshing ? 'Atualizando...' : 'Atualizar Ofertas'}
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          {filterTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs transition ${
                filter === t.id
                  ? 'bg-white/[0.15] text-white font-semibold'
                  : 'text-slate-300/80 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-300"
            strokeWidth={2}
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar jogo em promoção..."
            className="w-full rounded-md bg-white/[0.06] backdrop-blur-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:bg-white/[0.10] focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-300">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
          <p className="text-xs text-slate-400">
            Consultando promoções mais vendidas da Steam e menor preço no Brasil...
          </p>
        </div>
      ) : filteredDeals.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-400">
          Nenhuma oferta encontrada para o filtro selecionado.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredDeals.map((deal) => {
            const wished = wishlistAppIds.has(deal.appid);
            return (
              <div
                key={deal.appid}
                onClick={() => onSelectStoreApp(deal.appid)}
                className="group flex flex-col gap-2.5 cursor-pointer transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="console-card-focus relative aspect-[460/215] w-full overflow-hidden rounded-lg bg-[#0a0a0d] shadow-xl">
                  {deal.header_url && (
                    <img
                      src={deal.header_url}
                      alt={deal.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#060608]/85 to-transparent" />

                  <span className="font-numeric absolute left-2.5 top-2.5 rounded bg-emerald-400 px-2 py-0.5 text-xs font-bold text-[#060608] shadow">
                    -{deal.discount_pct}%
                  </span>

                  {deal.is_historical_low && (
                    <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-[#060608] shadow">
                      <Sparkles className="h-3 w-3" strokeWidth={2.3} />
                      Menor BR
                    </span>
                  )}

                  {deal.review_percent !== null && deal.review_percent > 0 && (
                    <span className="console-glass font-numeric absolute right-2.5 bottom-2 flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium text-white">
                      <ThumbsUp className="h-2.5 w-2.5 text-sky-400" strokeWidth={2.2} />
                      {deal.review_percent}%
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 px-0.5">
                  <h3 className="truncate text-sm font-semibold text-white group-hover:underline">
                    {deal.title}
                  </h3>

                  <div className="flex items-baseline gap-2">
                    <span className="font-numeric text-base font-bold text-white">
                      {deal.final_price}
                    </span>
                    <span className="font-numeric text-xs text-slate-400 line-through">
                      {deal.original_price}
                    </span>
                  </div>

                  {deal.historical_low_brl && (
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-300/80">
                      <TrendingDown
                        className="h-3 w-3 text-emerald-400 shrink-0"
                        strokeWidth={2.2}
                      />
                      <span className="truncate">
                        Menor no BR:{' '}
                        <strong className="text-slate-100">{deal.historical_low_brl}</strong>
                        {deal.historical_low_date ? ` (${deal.historical_low_date})` : ''}
                      </span>
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(e) => void handleQuickWishlist(e, deal)}
                      className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium transition ${
                        wished
                          ? 'bg-amber-400 text-slate-950 font-semibold'
                          : 'bg-white/[0.08] hover:bg-white/[0.16] text-white'
                      }`}
                    >
                      {wished ? (
                        <>
                          <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                          Na Wishlist
                        </>
                      ) : (
                        <>
                          <Bookmark className="h-3.5 w-3.5" strokeWidth={2} />
                          Desejos
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openExternalUrl(deal.steamdb_url);
                      }}
                      title="Abrir gráfico de preço no SteamDB"
                      className="flex items-center justify-center gap-1 rounded-md bg-white/[0.05] hover:bg-white/[0.14] px-2.5 py-1.5 text-[11px] font-medium text-sky-300 transition"
                    >
                      <BarChart3 className="h-3.5 w-3.5" strokeWidth={2} />
                      SteamDB
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

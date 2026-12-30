import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { WishlistItem } from '../types';
import { api, openExternalUrl } from '../api';

interface WishlistViewProps {
  steamConnected: boolean;
  onSelectStoreApp: (appid: number) => void;
  onWishlistChanged: () => Promise<void>;
}

export const WishlistView: React.FC<WishlistViewProps> = ({
  steamConnected,
  onSelectStoreApp,
  onWishlistChanged,
}) => {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [onlyOnSale, setOnlyOnSale] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const loadWishlist = async () => {
    setLoading(true);
    try {
      const res = await api.getWishlist();
      setItems(res.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWishlist();
  }, []);

  const filtered = useMemo(
    () => (onlyOnSale ? items.filter((i) => i.discount_pct > 0) : items),
    [items, onlyOnSale]
  );

  const handleImportSteam = async () => {
    setImporting(true);
    setStatusMsg('');
    try {
      const res = await api.importSteamWishlist();
      setItems(res.items || []);
      setStatusMsg(
        res.imported > 0
          ? `${res.imported} jogo(s) importado(s) da sua Lista de Desejos da Steam!`
          : 'Nenhum item retornado da Wishlist da Steam (verifique se está conectada/pública).'
      );
      await onWishlistChanged();
    } finally {
      setImporting(false);
    }
  };

  const handleRemove = async (e: React.MouseEvent, appid: number) => {
    e.stopPropagation();
    await api.removeFromWishlist(appid);
    setItems((prev) => prev.filter((i) => i.appid !== appid));
    await onWishlistChanged();
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-white">
            <Bookmark className="h-6 w-6 text-amber-400" strokeWidth={2} />
            Lista de Desejos
          </h1>
          <p className="mt-1 text-xs text-slate-300/80">
            Salve jogos de Promoções ou Lançamentos no TrophyHub e sincronize com sua Wishlist da Steam.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyOnSale((v) => !v)}
            className={`rounded-md px-3 py-2 text-xs transition ${
              onlyOnSale
                ? 'bg-emerald-500/25 text-emerald-200 font-semibold'
                : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
            }`}
          >
            Em Promoção ({items.filter((i) => i.discount_pct > 0).length})
          </button>

          {steamConnected && (
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportSteam()}
              className="flex items-center gap-1.5 rounded-md bg-white/[0.09] hover:bg-white/[0.16] px-3.5 py-2 text-xs font-medium text-white transition disabled:opacity-50"
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" strokeWidth={2} />
              )}
              Importar da Steam
            </button>
          )}
        </div>
      </div>

      {statusMsg && <p className="text-xs font-medium text-amber-200">{statusMsg}</p>}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center space-y-2">
          <Bookmark className="mx-auto h-8 w-8 text-slate-500" strokeWidth={1.8} />
          <p className="text-sm font-medium text-slate-300">
            {onlyOnSale
              ? 'Nenhum jogo da sua lista está em promoção no momento.'
              : 'Sua Lista de Desejos ainda está vazia.'}
          </p>
          <p className="text-xs text-slate-400">
            Explore as abas Promoções ou Lançamentos e clique em "+ Lista de Desejos", ou importe da Steam acima.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filtered.map((item) => (
            <div
              key={item.appid}
              onClick={() => onSelectStoreApp(item.appid)}
              className="group flex flex-col gap-2.5 cursor-pointer transition-transform hover:-translate-y-1"
            >
              <div className="console-card-focus relative aspect-[460/215] w-full overflow-hidden rounded-lg bg-[#0a0a0d] shadow-xl">
                {item.header_url && (
                  <img
                    src={item.header_url}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                )}
                {item.discount_pct > 0 && (
                  <span className="font-numeric absolute left-2.5 top-2.5 rounded bg-emerald-400 px-2 py-0.5 text-xs font-bold text-[#060608]">
                    -{item.discount_pct}%
                  </span>
                )}
                {item.is_historical_low && (
                  <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-[#060608]">
                    <Sparkles className="h-3 w-3" strokeWidth={2.2} />
                    Menor BR
                  </span>
                )}
              </div>

              <div className="space-y-1 px-0.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-sm font-semibold text-white group-hover:underline">
                    {item.title}
                  </h3>
                  {item.synced_to_steam && (
                    <span title="Sincronizado com a Wishlist da Steam">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-bold text-emerald-300">
                      {item.final_price || 'Ver preço'}
                    </span>
                    {item.original_price && item.discount_pct > 0 && (
                      <span className="text-xs text-slate-400 line-through">
                        {item.original_price}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openExternalUrl(`https://store.steampowered.com/app/${item.appid}/`);
                      }}
                      title="Abrir na Steam"
                      className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleRemove(e, item.appid)}
                      title="Remover da Lista de Desejos"
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

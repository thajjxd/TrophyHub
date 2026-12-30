import React from 'react';
import {
  ArrowLeft,
  Clock,
  Heart,
  Library,
  Trophy,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { PublicGameCard, PublicProfileDetail } from '../types';

interface PublicProfileViewProps {
  profile: PublicProfileDetail;
  isOwnProfile: boolean;
  isFollowing: boolean;
  canFollow: boolean;
  onToggleFollow: () => Promise<void>;
  onBack: () => void;
}

const PublicPosterCard: React.FC<{ game: PublicGameCard }> = ({ game }) => (
  <div className="group relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#0e0e14] ring-1 ring-white/[0.08] transition duration-300 hover:scale-[1.03] hover:ring-white/60">
    {game.cover_url ? (
      <img
        src={game.cover_url}
        alt={game.title}
        loading="lazy"
        className="h-full w-full object-cover"
      />
    ) : (
      <div
        className="flex h-full w-full items-center justify-center p-3 text-center text-xs font-bold text-white/80"
        style={{
          background: `linear-gradient(160deg, ${game.dominant_color || '#6366f1'}55, #0a0a0f)`,
        }}
      >
        {game.title}
      </div>
    )}

    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent p-2.5 pt-8">
      <p className="text-[11px] font-semibold text-white truncate">{game.title}</p>
      <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-300">
        <span>{game.platform_label}</span>
        <span className="font-numeric">
          {game.is_platinum ? '★ 100%' : `${Math.round(game.progress_pct)}%`}
        </span>
      </div>
      <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-white/15">
        <div
          className="h-full"
          style={{
            width: `${Math.min(100, Math.max(0, game.progress_pct))}%`,
            backgroundColor: game.is_platinum ? '#fbbf24' : '#ffffff',
          }}
        />
      </div>
    </div>
  </div>
);

export const PublicProfileView: React.FC<PublicProfileViewProps> = ({
  profile,
  isOwnProfile,
  isFollowing,
  canFollow,
  onToggleFollow,
  onBack,
}) => {
  const primary = profile.accent_color || '#6366f1';
  const secondary = profile.secondary_color || primary;

  return (
    <div className="pb-20 space-y-10">
      {/* Hero Full-Bleed do Perfil Público */}
      <section className="relative min-h-[42vh] w-full overflow-hidden pt-20 pb-10">
        {profile.banner_url ? (
          <img
            src={profile.banner_url}
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
          />
        ) : (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 80% 90% at 25% 25%, ${primary}66 0%, transparent 65%), radial-gradient(ellipse 70% 80% at 85% 40%, ${secondary}44 0%, transparent 65%)`,
            }}
          />
        )}

        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `
              radial-gradient(ellipse 70% 75% at 20% 35%, ${primary}44 0%, transparent 65%),
              linear-gradient(180deg, rgba(6,6,8,0.35) 0%, rgba(6,6,8,0.55) 60%, #060608 100%)
            `,
          }}
        />

        <div className="relative z-10 px-6 sm:px-12 space-y-8">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="console-btn-secondary flex items-center gap-2 rounded-full px-4 py-1.5 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar ao Meu Perfil
            </button>

            {!isOwnProfile && canFollow && (
              <button
                type="button"
                onClick={() => void onToggleFollow()}
                className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  isFollowing
                    ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-rose-500/20 hover:border-rose-400/35 hover:text-rose-200'
                    : 'console-btn-primary'
                }`}
              >
                {isFollowing ? (
                  <>
                    <UserCheck className="h-3.5 w-3.5" />
                    Seguindo
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5" />
                    Seguir Jogador
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6 pt-4">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-[#12121a] ring-2 ring-white/25 shadow-2xl flex items-center justify-center">
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.nickname}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-3xl font-extrabold text-white">
                  {(profile.nickname || profile.username).slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>

            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="console-glass rounded-full px-3 py-0.5 text-[11px] font-semibold text-white">
                  {profile.title_badge || 'Caçador de Platinas'}
                </span>
                <span className="font-numeric text-xs text-slate-300">@{profile.username}</span>
              </div>
              <h1 className="font-display text-4xl font-extrabold tracking-[-0.025em] text-white">
                {profile.nickname}
              </h1>
              {profile.bio && (
                <p className="max-w-2xl text-xs text-slate-300 leading-relaxed">{profile.bio}</p>
              )}
            </div>
          </div>

          {/* Estatísticas Gerais */}
          <div className="flex flex-wrap items-center gap-8 border-t border-white/[0.08] pt-5">
            <div className="flex items-center gap-2.5">
              <Library className="h-4 w-4 text-slate-400" />
              <div>
                <p className="font-numeric text-xl font-bold text-white">{profile.total_games}</p>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Jogos</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock className="h-4 w-4 text-slate-400" />
              <div>
                <p className="font-numeric text-xl font-bold text-white">
                  {profile.total_hours}h
                </p>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Horas Jogadas</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Trophy className="h-4 w-4 text-amber-400" />
              <div>
                <p className="font-numeric text-xl font-bold text-amber-300">
                  {profile.platinum_count}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Platinas</p>
              </div>
            </div>
            <div>
              <p className="font-numeric text-xl font-bold text-white">
                {profile.unlocked_achievements}
                <span className="text-xs font-normal text-slate-400">
                  {' '}
                  / {profile.total_achievements}
                </span>
              </p>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Conquistas</p>
            </div>
          </div>
        </div>
      </section>

      {/* Vitrine: Favoritos, Platinas e Jogados Recentemente */}
      <div className="px-6 sm:px-12 space-y-10">
        {profile.favorite_games && profile.favorite_games.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-white">
              <Heart className="h-4 w-4 text-rose-400 fill-current" />
              Jogos Favoritos
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {profile.favorite_games.map((g, i) => (
                <PublicPosterCard key={`${g.external_id}-${i}`} game={g} />
              ))}
            </div>
          </section>
        )}

        {profile.platinum_games && profile.platinum_games.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-white">
              <Trophy className="h-4 w-4 text-amber-400" />
              Platinas ({profile.platinum_games.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {profile.platinum_games.map((g, i) => (
                <PublicPosterCard key={`${g.external_id}-${i}`} game={g} />
              ))}
            </div>
          </section>
        )}

        {profile.recent_games && profile.recent_games.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display flex items-center gap-2 text-lg font-bold text-white">
              <Clock className="h-4 w-4 text-sky-400" />
              Jogados Recentemente
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {profile.recent_games.map((g, i) => (
                <PublicPosterCard key={`${g.external_id}-${i}`} game={g} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

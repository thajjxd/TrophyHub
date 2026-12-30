import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Cloud,
  CloudUpload,
  Edit3,
  Globe,
  Heart,
  ImagePlus,
  Library,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Search,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  CloudStatus,
  DashboardStats,
  Game,
  PublicProfileDetail,
  PublicProfileSummary,
  UserProfile,
} from '../types';
import { api, resolveCoverUrl } from '../api';
import { GamePosterCard } from './GamePosterCard';
import { PublicProfileView } from './PublicProfileView';

interface ProfileViewProps {
  profile: UserProfile;
  cloud?: CloudStatus;
  games: Game[];
  stats: DashboardStats;
  onSelectGame: (gameId: number) => void;
  onProfileUpdated: () => Promise<void>;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  cloud,
  games,
  stats,
  onSelectGame,
  onProfileUpdated,
}) => {
  const [editing, setEditing] = useState(false);
  const [nick, setNick] = useState(profile.nickname);
  const [titleBadge, setTitleBadge] = useState(profile.title_badge);
  const [bio, setBio] = useState(profile.bio);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);

  // Modal rápido para escolher Jogos Favoritos
  const [favPickerOpen, setFavPickerOpen] = useState(false);
  const [favSearch, setFavSearch] = useState('');

  // Camada Social na Nuvem (Buscar Jogadores, Amigos & Conta TrophyHub)
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [cloudAuthTab, setCloudAuthTab] = useState<'signup' | 'login'>('signup');
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudUsername, setCloudUsername] = useState(
    (profile.nickname || '').toLowerCase().replace(/[^a-z0-9_]/g, '')
  );
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [playerQuery, setPlayerQuery] = useState('');
  const [playerResults, setPlayerResults] = useState<PublicProfileSummary[]>([]);
  const [searchingPlayers, setSearchingPlayers] = useState(false);
  const [friends, setFriends] = useState<PublicProfileSummary[]>([]);
  const [viewingProfile, setViewingProfile] = useState<PublicProfileDetail | null>(null);
  const [loadingPublicProfile, setLoadingPublicProfile] = useState(false);

  const refreshFriends = async () => {
    if (!cloud?.authenticated) {
      setFriends([]);
      return;
    }
    try {
      const res = await api.cloudListFriends();
      setFriends(res.friends || []);
    } catch {
      // silencioso
    }
  };

  useEffect(() => {
    void refreshFriends();
  }, [cloud?.authenticated]);

  const handleSearchPlayers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearchingPlayers(true);
    try {
      const res = await api.cloudSearchProfiles(playerQuery);
      setPlayerResults(res.profiles || []);
    } finally {
      setSearchingPlayers(false);
    }
  };

  const handleOpenPublicProfile = async (username: string) => {
    setLoadingPublicProfile(true);
    try {
      const res = await api.cloudGetProfile(username);
      setViewingProfile(res.profile);
    } catch {
      setCloudMsg({ text: `Não foi possível abrir o perfil @${username}.`, ok: false });
    } finally {
      setLoadingPublicProfile(false);
    }
  };

  const handleCloudAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      const res =
        cloudAuthTab === 'signup'
          ? await api.cloudSignup(cloudEmail, cloudPassword, cloudUsername)
          : await api.cloudLogin(cloudEmail, cloudPassword);
      setCloudMsg({ text: res.message, ok: res.ok });
      const needsConfirm =
        'needs_email_confirmation' in res && Boolean(res.needs_email_confirmation);
      if (res.ok && !needsConfirm) {
        setCloudModalOpen(false);
        setCloudPassword('');
        await onProfileUpdated();
        await refreshFriends();
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPublish = async (isPublic?: boolean) => {
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      const res = await api.cloudPublish(isPublic);
      setCloudMsg({ text: res.message, ok: res.ok });
      if (res.ok) await onProfileUpdated();
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudLogout = async () => {
    await api.cloudLogout();
    setFriends([]);
    setCloudMsg({ text: 'Desconectado da conta TrophyHub na nuvem.', ok: true });
    await onProfileUpdated();
  };

  const friendIdSet = useMemo(() => new Set(friends.map((f) => f.id)), [friends]);

  const favoriteGames = useMemo(() => games.filter((g) => g.is_favorite), [games]);

  // Cor principal forte do perfil: Banner > Avatar > 1º Favorito > 1º Recente
  const primaryColor =
    profile.accent_color ||
    favoriteGames[0]?.dominant_color ||
    stats.recent_games[0]?.dominant_color ||
    '#6366f1';

  const secondaryColor =
    profile.secondary_color ||
    favoriteGames[1]?.dominant_color ||
    primaryColor;

  const avatarSrc = resolveCoverUrl(profile.avatar_url);
  const bannerSrc =
    resolveCoverUrl(profile.banner_url) ||
    resolveCoverUrl(favoriteGames[0]?.cover_api_url || stats.recent_games[0]?.cover_api_url || '');

  const pickerMatches = useMemo(() => {
    const q = favSearch.trim().toLowerCase();
    const list = q
      ? games.filter((g) => g.title.toLowerCase().includes(q))
      : [...games].sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || b.playtime_minutes - a.playtime_minutes);
    return list.slice(0, 30);
  }, [games, favSearch]);

  if (viewingProfile) {
    const isFollowing = friendIdSet.has(viewingProfile.id);
    return (
      <PublicProfileView
        profile={viewingProfile}
        isOwnProfile={Boolean(cloud?.user_id && viewingProfile.id === cloud.user_id)}
        isFollowing={isFollowing}
        canFollow={Boolean(cloud?.authenticated)}
        onToggleFollow={async () => {
          if (isFollowing) {
            await api.cloudUnfollowFriend(viewingProfile.id);
          } else {
            await api.cloudFollowFriend(viewingProfile.id);
          }
          await refreshFriends();
        }}
        onBack={() => setViewingProfile(null)}
      />
    );
  }

  const handleSaveText = async () => {
    setSaving(true);
    try {
      await api.updateProfile({
        nickname: nick.trim() || 'Jogador',
        title_badge: titleBadge.trim() || 'Caçador de Platinas',
        bio,
      });
      await onProfileUpdated();
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMedia = async (kind: 'avatar' | 'banner', file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    try {
      await api.uploadProfileMedia(kind, file);
      await onProfileUpdated();
    } finally {
      setUploading(null);
    }
  };

  const handleToggleFavorite = async (game: Game) => {
    await api.updateGame(game.id, { is_favorite: !game.is_favorite });
    await onProfileUpdated();
  };

  // Nível simbólico baseado em horas e platinas
  const gamerLevel = Math.max(
    1,
    Math.floor(stats.total_hours / 65) + stats.platinum_count * 5 + 1
  );

  return (
    <div className="space-y-10 pb-20">
      {/* Banner Cinematográfico Full-Bleed sangrando no topo por trás da TopNav */}
      <section className="relative w-full overflow-hidden">
        <div className="relative h-72 sm:h-80 w-full overflow-hidden">
          {bannerSrc ? (
            <img
              src={bannerSrc}
              alt="Banner do perfil"
              className={`h-full w-full object-cover ${
                profile.banner_url ? '' : 'blur-xl scale-110 opacity-70'
              }`}
            />
          ) : (
            <div
              className="h-full w-full"
              style={{
                background: `linear-gradient(125deg, ${primaryColor}aa, ${secondaryColor}66, #060608)`,
              }}
            />
          )}

          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(180deg, rgba(6,6,8,0.32) 0%, rgba(6,6,8,0.55) 55%, #060608 100%)`,
            }}
          />

          <div className="absolute right-6 sm:right-12 top-20 flex flex-wrap items-center justify-end gap-2">
            {cloud?.authenticated ? (
              <>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudPublish()}
                  className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  {cloudBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5 text-emerald-300" />
                  )}
                  <span>@{cloud.username} • Publicar</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCloudPublish(!cloud.is_public)}
                  title={cloud.is_public ? 'Perfil Público (clique para privar)' : 'Perfil Privado (clique para publicar)'}
                  className="console-btn-secondary flex items-center gap-1 rounded-full px-3 py-1.5 text-xs"
                >
                  {cloud.is_public ? (
                    <Globe className="h-3.5 w-3.5 text-sky-300" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCloudLogout()}
                  title="Sair da conta na nuvem"
                  className="console-btn-secondary flex items-center rounded-full px-2.5 py-1.5 text-xs text-rose-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setCloudModalOpen(true)}
                className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
              >
                <Cloud className="h-3.5 w-3.5 text-sky-300" />
                <span>Publicar Perfil na Nuvem</span>
              </button>
            )}

            <label className="console-btn-secondary flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs cursor-pointer">
              <ImagePlus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{uploading === 'banner' ? 'Enviando...' : 'Alterar Banner'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleUploadMedia('banner', e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setNick(profile.nickname);
                setTitleBadge(profile.title_badge);
                setBio(profile.bio);
                setEditing((v) => !v);
              }}
              className="console-btn-primary flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs"
            >
              <Edit3 className="h-3.5 w-3.5" strokeWidth={2.2} />
              {editing ? 'Fechar Edição' : 'Editar Perfil'}
            </button>
          </div>
        </div>

        <div className="relative px-6 sm:px-12 pb-4 -mt-16 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="flex items-end gap-5">
            {/* Avatar Customizável */}
            <label className="group relative h-28 w-28 shrink-0 overflow-hidden rounded-xl border-2 bg-[#0d1019] cursor-pointer shadow-2xl"
              style={{
                borderColor: primaryColor,
                boxShadow: `0 0 36px ${primaryColor}66`,
              }}
            >
              {avatarSrc ? (
                <img src={avatarSrc} alt={profile.nickname} className="h-full w-full object-cover" />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center text-3xl font-bold text-white"
                  style={{
                    background: `linear-gradient(135deg, ${primaryColor}aa, ${secondaryColor}66)`,
                  }}
                >
                  {profile.nickname.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/65 opacity-0 group-hover:opacity-100 transition text-white">
                <Camera className="h-5 w-5 mb-1" strokeWidth={2} />
                <span className="text-[10px] font-medium">
                  {uploading === 'avatar' ? 'Salvando...' : 'Trocar Foto'}
                </span>
              </div>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleUploadMedia('avatar', e.target.files?.[0])}
              />
            </label>

            <div className="space-y-1.5 pb-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {profile.nickname}
                </h1>
                <span
                  className="rounded px-2.5 py-0.5 text-[11px] font-semibold text-white border border-white/20"
                  style={{ backgroundColor: `${primaryColor}99` }}
                >
                  {profile.title_badge}
                </span>
                <span className="rounded bg-white/10 backdrop-blur-md border border-white/15 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                  Nv. {gamerLevel}
                </span>
              </div>

              <p className="text-xs text-slate-300 max-w-xl">
                {profile.bio ||
                  'Personalize sua bio, foto, banner e escolha seus jogos favoritos para montar sua vitrine gamer.'}
              </p>
            </div>
          </div>

          {/* Métricas Inline */}
          <div className="flex flex-wrap items-center gap-5 border-t sm:border-t-0 border-white/10 pt-3 sm:pt-0">
            <div className="text-left sm:text-right">
              <p className="text-lg font-bold text-white leading-tight">{stats.total_hours}h</p>
              <p className="text-[11px] text-slate-300/80 flex items-center sm:justify-end gap-1">
                <Clock className="h-3 w-3" strokeWidth={2} /> Jogadas
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-lg font-bold text-white leading-tight">{stats.total_games}</p>
              <p className="text-[11px] text-slate-300/80 flex items-center sm:justify-end gap-1">
                <Library className="h-3 w-3" strokeWidth={2} /> Jogos
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-lg font-bold text-amber-300 leading-tight">{stats.platinum_count}</p>
              <p className="text-[11px] text-slate-300/80 flex items-center sm:justify-end gap-1">
                <Trophy className="h-3 w-3 text-amber-400" strokeWidth={2} /> Platinas
              </p>
            </div>
          </div>
        </div>

        {/* Painel inline de Edição de Nick / Título / Bio */}
        {cloudMsg && (
          <div className="px-6 sm:px-12 pt-3">
            <div
              className={`console-glass rounded-xl px-4 py-2.5 text-xs font-medium ${
                cloudMsg.ok
                  ? 'border-emerald-400/30 text-emerald-300'
                  : 'border-rose-400/30 text-rose-300'
              }`}
            >
              {cloudMsg.text}
            </div>
          </div>
        )}

        {/* Barra Social: Buscar Jogadores (@username) + Amigos Seguindo */}
        <div className="px-6 sm:px-12 pt-5 space-y-4">
          <div className="console-glass rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Users className="h-4 w-4 text-sky-400" />
                <span>Comunidade & Perfis de Amigos</span>
                {loadingPublicProfile && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
              </div>

              <form onSubmit={handleSearchPlayers} className="flex items-center gap-2 sm:w-80">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={playerQuery}
                    onChange={(e) => setPlayerQuery(e.target.value)}
                    placeholder="Buscar jogador por @username ou nome..."
                    className="w-full rounded-full bg-white/[0.06] border border-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-white/30"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchingPlayers}
                  className="console-btn-primary rounded-full px-3.5 py-1.5 text-xs disabled:opacity-50"
                >
                  {searchingPlayers ? '...' : 'Buscar'}
                </button>
              </form>
            </div>

            {/* Amigos que você segue */}
            {friends.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-400">Seguindo:</span>
                {friends.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => void handleOpenPublicProfile(f.username)}
                    className="flex items-center gap-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 pl-1.5 pr-3 py-1 text-xs text-white transition"
                  >
                    <div className="h-5 w-5 overflow-hidden rounded-full bg-slate-800 flex items-center justify-center text-[9px] font-bold">
                      {f.avatar_url ? (
                        <img src={f.avatar_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        f.nickname.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <span className="font-medium">{f.nickname}</span>
                    <span className="font-numeric text-[10px] text-amber-300">
                      ★ {f.platinum_count}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Resultados da busca de jogadores */}
            {playerResults.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-white/[0.06]">
                {playerResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleOpenPublicProfile(p.username)}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] p-2.5 text-left transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-slate-900 flex items-center justify-center text-xs font-bold text-white"
                        style={{ borderColor: p.accent_color || '#6366f1' }}
                      >
                        {p.avatar_url ? (
                          <img src={p.avatar_url} alt="" className="h-full w-full object-cover" />
                        ) : (
                          p.nickname.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-white">{p.nickname}</p>
                        <p className="font-numeric truncate text-[10px] text-slate-400">
                          @{p.username} • {p.total_games} jogos • {p.total_hours}h
                        </p>
                      </div>
                    </div>
                    <span className="font-numeric shrink-0 text-xs font-bold text-amber-300">
                      ★ {p.platinum_count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Painel inline de Edição de Nick / Título / Bio */}
        {editing && (
          <div className="border-t border-white/10 bg-black/35 backdrop-blur-2xl px-6 py-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Nickname
                </label>
                <input
                  value={nick}
                  onChange={(e) => setNick(e.target.value)}
                  className="w-full rounded-md bg-white/[0.06] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-white/35"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Título / Tag do Perfil
                </label>
                <input
                  value={titleBadge}
                  onChange={(e) => setTitleBadge(e.target.value)}
                  placeholder="Ex: Caçador de Platinas, Soulslike Enjoyer..."
                  className="w-full rounded-md bg-white/[0.06] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-white/35"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Bio / Frase
              </label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Conte um pouco sobre seus gêneros favoritos ou próxima platina..."
                className="w-full rounded-md bg-white/[0.06] border border-white/15 p-2.5 text-xs text-white focus:outline-none focus:border-white/35"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-md px-3.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveText()}
                className="rounded-md px-4 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
                style={{ backgroundColor: primaryColor }}
              >
                {saving ? 'Salvando...' : 'Salvar Perfil'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Vitrine de Jogos Favoritos */}
      <section className="px-6 sm:px-12 space-y-4">
        <div className="flex items-center justify-between pb-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Heart className="h-4 w-4 text-rose-400 fill-rose-400" strokeWidth={2} />
            Jogos Favoritos ({favoriteGames.length})
          </h2>
          <button
            type="button"
            onClick={() => setFavPickerOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 px-3 py-1.5 text-xs font-medium text-white transition"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            Escolher Favoritos
          </button>
        </div>

        {favoriteGames.length === 0 ? (
          <div className="glass-surface rounded-xl py-10 px-6 text-center space-y-3">
            <Sparkles className="mx-auto h-6 w-6 text-slate-300/70" strokeWidth={2} />
            <p className="text-sm font-medium text-slate-200">
              Escolha seus jogos favoritos para destacar na sua vitrine
            </p>
            <button
              type="button"
              onClick={() => setFavPickerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
              style={{ backgroundColor: primaryColor }}
            >
              <Heart className="h-3.5 w-3.5" strokeWidth={2} />
              Selecionar Jogos Favoritos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {favoriteGames.map((g) => (
              <GamePosterCard key={g.id} game={g} onSelect={onSelectGame} />
            ))}
          </div>
        )}
      </section>

      {/* Jogados Recentemente */}
      <section className="px-6 sm:px-12 space-y-4">
        <div className="flex items-center justify-between pb-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Clock className="h-4 w-4 text-slate-300" strokeWidth={2} />
            Jogados Recentemente
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {stats.recent_games.slice(0, 6).map((g) => (
            <GamePosterCard key={g.id} game={g} onSelect={onSelectGame} />
          ))}
        </div>
      </section>

      {/* Modal Seletor de Favoritos */}
      {favPickerOpen && (
        <div
          onClick={() => setFavPickerOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-lg p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-xl bg-[#0e111b]/95 backdrop-blur-3xl border border-white/15 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-white">Escolher Jogos Favoritos</h3>
              <button
                type="button"
                onClick={() => setFavPickerOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>

            <div className="p-3 border-b border-white/10">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" strokeWidth={2} />
                <input
                  value={favSearch}
                  onChange={(e) => setFavSearch(e.target.value)}
                  placeholder="Buscar jogo na sua biblioteca..."
                  className="w-full rounded-md bg-white/[0.06] border border-white/10 pl-8 pr-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto p-2 space-y-1">
              {pickerMatches.map((g) => {
                const cov = resolveCoverUrl(g.cover_api_url);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void handleToggleFavorite(g)}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition ${
                      g.is_favorite
                        ? 'bg-rose-500/15 border border-rose-400/30'
                        : 'hover:bg-white/[0.06] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-7 shrink-0 overflow-hidden rounded bg-slate-900 border border-white/10">
                        {cov && <img src={cov} alt="" className="h-full w-full object-cover" />}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-white">{g.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {g.platform_label} • {g.playtime_hours}h
                        </p>
                      </div>
                    </div>
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded ${
                        g.is_favorite
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {g.is_favorite ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                      ) : (
                        <Heart className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Conta TrophyHub na Nuvem (Criar Conta @username / Entrar) */}
      {cloudModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
          <div className="console-glass w-full max-w-md rounded-2xl border border-white/15 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Perfil TrophyHub na Nuvem
                </h3>
                <p className="text-[11px] text-slate-400">
                  Permite que seus amigos encontrem seu @username e vejam suas platinas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloudModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-1.5 rounded-lg bg-white/[0.05] p-1">
              <button
                type="button"
                onClick={() => setCloudAuthTab('signup')}
                className={`flex-1 rounded-md py-1.5 text-xs transition ${
                  cloudAuthTab === 'signup'
                    ? 'bg-white text-[#060608] font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Criar Conta
              </button>
              <button
                type="button"
                onClick={() => setCloudAuthTab('login')}
                className={`flex-1 rounded-md py-1.5 text-xs transition ${
                  cloudAuthTab === 'login'
                    ? 'bg-white text-[#060608] font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Já tenho conta
              </button>
            </div>

            <form onSubmit={handleCloudAuthSubmit} className="space-y-3">
              {cloudAuthTab === 'signup' && (
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">
                    Seu @username público (único)
                  </label>
                  <input
                    value={cloudUsername}
                    onChange={(e) => setCloudUsername(e.target.value)}
                    placeholder="ex: thajj"
                    required
                    className="font-numeric w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">E-mail</label>
                <input
                  type="email"
                  value={cloudEmail}
                  onChange={(e) => setCloudEmail(e.target.value)}
                  placeholder="voce@email.com"
                  required
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Senha</label>
                <input
                  type="password"
                  value={cloudPassword}
                  onChange={(e) => setCloudPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  required
                  minLength={6}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                />
              </div>

              {cloudMsg && (
                <p
                  className={`text-xs ${cloudMsg.ok ? 'text-emerald-300' : 'text-rose-300'}`}
                >
                  {cloudMsg.text}
                </p>
              )}

              <button
                type="submit"
                disabled={cloudBusy}
                className="console-btn-primary w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs disabled:opacity-50"
              >
                {cloudBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {cloudAuthTab === 'signup'
                  ? 'Criar Conta & Publicar Meu Perfil'
                  : 'Entrar & Sincronizar Perfil'}
              </button>

              <p className="text-[10px] text-slate-500 text-center">
                Apenas seu cartão de perfil público sobe para a nuvem. Tokens da Steam e PSN nunca
                saem do seu PC.
              </p>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

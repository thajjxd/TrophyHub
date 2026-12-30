import type {
  Achievement,
  BootstrapResponse,
  CloudStatus,
  Game,
  PlayStatus,
  PublicProfileDetail,
  PublicProfileSummary,
  ReleaseCalendarResponse,
  StoreAppDetail,
  StoreDeal,
  SyncState,
  TelemetryLiveSnapshot,
  TelemetrySessionRecord,
  UserProfile,
  WishlistItem,
} from './types';

export const API_BASE =
  window.trophyhubDesktop?.backendUrl || 'http://127.0.0.1:18472';

export function resolveCoverUrl(coverApiUrl: string): string {
  if (!coverApiUrl) return '';
  if (coverApiUrl.startsWith('http')) return coverApiUrl;
  return `${API_BASE}${coverApiUrl}`;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (window.trophyhubDesktop?.openExternal) {
    await window.trophyhubDesktop.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function openAchievementGuideSearch(gameTitle: string, achievementName: string): void {
  const q = encodeURIComponent(`${gameTitle} ${achievementName} guide trophy`);
  void openExternalUrl(`https://www.google.com/search?q=${q}`);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const localToken = window.trophyhubDesktop?.localToken || '';
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(localToken ? { 'X-TrophyHub-Token': localToken } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  bootstrap: () => requestJson<BootstrapResponse>('/api/bootstrap'),
  syncStatus: () => requestJson<SyncState>('/api/sync/status'),
  startSync: (source: 'all' | 'steam' | 'psn' = 'all') =>
    requestJson<{ started: boolean; sync: SyncState }>(
      `/api/sync/start?source=${encodeURIComponent(source)}`,
      { method: 'POST' }
    ),

  toggleAutoSync: (enabled: boolean) =>
    requestJson<SyncState>('/api/sync/auto-toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  checkIncrementalNow: () =>
    requestJson<{ updated_games: number; sync: SyncState }>('/api/sync/check-now', {
      method: 'POST',
    }),

  getGameDetail: (gameId: number) =>
    requestJson<{ game: Game; achievements: Achievement[] }>(`/api/games/${gameId}`),

  syncGameAchievements: (gameId: number) =>
    requestJson<{ synced_count: number; game: Game; achievements: Achievement[] }>(
      `/api/games/${gameId}/sync-achievements`,
      { method: 'POST' }
    ),

  updateGame: (
    gameId: number,
    patch: {
      play_status?: PlayStatus;
      is_favorite?: boolean;
      personal_notes?: string;
      guide_links?: string;
      playtime_hours?: number;
      manual_progress_pct?: number;
      launch_target?: string;
    }
  ) =>
    requestJson<{ game: Game }>(`/api/games/${gameId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  updateProfile: (patch: {
    nickname?: string;
    title_badge?: string;
    bio?: string;
    accent_color?: string;
  }) =>
    requestJson<{ profile: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadProfileMedia: (kind: 'avatar' | 'banner', file: File) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    return requestJson<{ profile: UserProfile; extracted_color: string }>('/api/profile/media', {
      method: 'POST',
      body: form,
    });
  },

  deleteGame: (gameId: number) =>
    requestJson<{ deleted: boolean }>(`/api/games/${gameId}`, { method: 'DELETE' }),

  createManualGame: (formData: FormData) =>
    requestJson<{ game: Game }>('/api/games/manual', {
      method: 'POST',
      body: formData,
    }),

  addManualAchievement: (
    gameId: number,
    payload: { name: string; description?: string; unlocked?: boolean; is_missable?: boolean }
  ) =>
    requestJson<{ achievement: Achievement; game: Game }>(`/api/games/${gameId}/achievements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  patchAchievement: (
    achievementId: number,
    payload: { is_missable?: boolean; is_focused?: boolean; unlocked?: boolean }
  ) =>
    requestJson<{ achievement: Achievement; game: Game | null }>(
      `/api/achievements/${achievementId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  connectLocalSteamAccount: (steamId64: string, personaName: string) =>
    requestJson<{ connected: boolean; sync_started: boolean }>('/api/auth/steam/session', {
      method: 'POST',
      body: JSON.stringify({
        steam_id64: steamId64,
        access_token: '',
        persona_name: personaName,
        auto_sync: true,
      }),
    }),

  saveSteamApiKey: (apiKey: string, steamId64: string, autoSync = true) =>
    requestJson<{ valid: boolean; message: string; sync_started: boolean }>(
      '/api/auth/steam/apikey',
      {
        method: 'POST',
        body: JSON.stringify({
          api_key: apiKey,
          steam_id64: steamId64,
          auto_sync: autoSync,
        }),
      }
    ),

  disconnectSteam: () =>
    requestJson<{ disconnected: boolean }>('/api/auth/steam/disconnect', { method: 'POST' }),

  connectPsn: (payload: {
    npsso?: string;
    online_id?: string;
    auth_mode?: 'npsso' | 'popup' | 'public_id';
    auto_sync?: boolean;
    persist_npsso_in_db?: boolean;
  }) =>
    requestJson<{
      valid: boolean;
      message: string;
      online_id?: string;
      sync_started: boolean;
    }>('/api/auth/psn/connect', {
      method: 'POST',
      body: JSON.stringify({
        npsso: payload.npsso || '',
        online_id: payload.online_id || '',
        auth_mode: payload.auth_mode || 'npsso',
        auto_sync: payload.auto_sync ?? true,
        persist_npsso_in_db: payload.persist_npsso_in_db ?? true,
      }),
    }),

  disconnectPsn: () =>
    requestJson<{ disconnected: boolean }>('/api/auth/psn/disconnect', { method: 'POST' }),

  createBackup: () =>
    requestJson<{ created: boolean; filename: string; backups_count: number }>(
      '/api/backups/create',
      { method: 'POST' }
    ),

  openDataFolder: () =>
    requestJson<{ opened: boolean }>('/api/backups/open-folder', { method: 'POST' }),

  seedMock: () => requestJson<{ seeded: number }>('/api/mock/seed', { method: 'POST' }),
  clearMock: () => requestJson<{ removed: number }>('/api/mock', { method: 'DELETE' }),

  getStoreDeals: (refresh = false) =>
    requestJson<{ deals: StoreDeal[]; count: number }>(
      `/api/store/deals${refresh ? '?refresh=true' : ''}`
    ),

  getStoreReleases: (refresh = false) =>
    requestJson<ReleaseCalendarResponse>(
      `/api/store/releases${refresh ? '?refresh=true' : ''}`
    ),

  getStoreAppDetail: (appid: number) =>
    requestJson<{
      app: StoreAppDetail;
      in_wishlist: boolean;
      owned_game_id: number | null;
      steam_wishlist_sync_ready: boolean;
    }>(`/api/store/app/${appid}`),

  getWishlist: () =>
    requestJson<{
      items: WishlistItem[];
      count: number;
      steam_wishlist_sync_ready: boolean;
    }>('/api/wishlist'),

  addToWishlist: (
    appid: number,
    payload: {
      title?: string;
      header_url?: string;
      poster_url?: string;
      dominant_color?: string;
      final_price?: string;
      original_price?: string;
      discount_pct?: number;
      is_historical_low?: boolean;
    }
  ) =>
    requestJson<{ item: WishlistItem; synced_to_steam: boolean }>(`/api/wishlist/${appid}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  removeFromWishlist: (appid: number) =>
    requestJson<{ removed: boolean; synced_to_steam: boolean }>(`/api/wishlist/${appid}`, {
      method: 'DELETE',
    }),

  importSteamWishlist: () =>
    requestJson<{ imported: number; items: WishlistItem[] }>('/api/wishlist/import-steam', {
      method: 'POST',
    }),

  getGameTelemetry: (gameId: number) =>
    requestJson<{ sessions: TelemetrySessionRecord[]; live: TelemetryLiveSnapshot }>(
      `/api/games/${gameId}/telemetry`
    ),

  getTelemetryLive: () => requestJson<TelemetryLiveSnapshot>('/api/telemetry/live'),

  toggleTelemetry: (enabled: boolean) =>
    requestJson<TelemetryLiveSnapshot>('/api/telemetry/toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  startTelemetrySession: (gameId: number, presetApplied = '') =>
    requestJson<TelemetryLiveSnapshot>('/api/telemetry/session/start', {
      method: 'POST',
      body: JSON.stringify({ game_id: gameId, preset_applied: presetApplied }),
    }),

  stopTelemetrySession: () =>
    requestJson<{ saved: boolean; session: TelemetrySessionRecord | null }>(
      '/api/telemetry/session/stop',
      { method: 'POST' }
    ),

  cloudSignup: (email: string, password: string, username: string) =>
    requestJson<{
      ok: boolean;
      message: string;
      needs_email_confirmation?: boolean;
      status?: CloudStatus;
    }>('/api/cloud/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, username }),
    }),

  cloudLogin: (email: string, password: string) =>
    requestJson<{ ok: boolean; message: string; status?: CloudStatus }>(
      '/api/cloud/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }
    ),

  cloudLogout: () =>
    requestJson<{ ok: boolean; status: CloudStatus }>('/api/cloud/auth/logout', {
      method: 'POST',
    }),

  cloudPublish: (isPublic?: boolean) =>
    requestJson<{ ok: boolean; message: string; status?: CloudStatus }>(
      '/api/cloud/profile/publish',
      {
        method: 'POST',
        body: JSON.stringify({ is_public: isPublic }),
      }
    ),

  cloudSearchProfiles: (q = '') =>
    requestJson<{ profiles: PublicProfileSummary[]; count: number }>(
      `/api/cloud/profiles/search?q=${encodeURIComponent(q)}`
    ),

  cloudGetProfile: (username: string) =>
    requestJson<{ profile: PublicProfileDetail }>(
      `/api/cloud/profiles/${encodeURIComponent(username)}`
    ),

  cloudListFriends: () =>
    requestJson<{ friends: PublicProfileSummary[]; count: number }>('/api/cloud/friends'),

  cloudFollowFriend: (friendId: string) =>
    requestJson<{ ok: boolean; message?: string }>(
      `/api/cloud/friends/${encodeURIComponent(friendId)}`,
      { method: 'POST' }
    ),

  cloudUnfollowFriend: (friendId: string) =>
    requestJson<{ ok: boolean; message?: string }>(
      `/api/cloud/friends/${encodeURIComponent(friendId)}`,
      { method: 'DELETE' }
    ),
};

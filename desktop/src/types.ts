export type PlayStatus = 'playing' | 'backlog' | 'completed' | 'platinum' | 'dropped';

export interface Game {
  id: number;
  external_id: string;
  source: string;
  platform_label: string;
  title: string;
  playtime_minutes: number;
  playtime_hours: number;
  cover_url: string;
  cover_api_url: string;
  hero_url?: string;
  logo_url?: string;
  dominant_color: string;
  play_status: PlayStatus;
  is_installed: boolean;
  is_favorite: boolean;
  launch_uri: string;
  last_played_at: string | null;
  manual_progress_pct: number | null;
  personal_notes: string;
  guide_links: string;
  is_mock: boolean;
  achievements_synced: boolean;
  total_achievements: number;
  unlocked_achievements: number;
  progress_pct: number;
  is_platinum: boolean;
  is_app?: boolean;
  status_category: 'platinado' | 'em_andamento' | 'nao_iniciado';
}

export interface Achievement {
  id: number;
  game_id: number;
  external_id: string;
  name: string;
  description: string;
  icon_url: string;
  unlocked: boolean;
  unlock_time: string | null;
  is_missable: boolean;
  is_focused: boolean;
  rarity_pct: number | null;
}

export interface FocusedAchievementItem {
  id: number;
  game_id: number;
  name: string;
  description: string;
  icon_url: string;
  is_missable: boolean;
  game_title: string;
  platform_label: string;
  dominant_color: string;
  cover_api_url: string;
}

export interface UnlockEvent {
  id: number;
  game_id: number;
  game_title: string;
  platform_label: string;
  new_count: number;
  names: string[];
  is_platinum: boolean;
  timestamp: string;
}

export interface SyncState {
  is_running: boolean;
  active_source?: string;
  phase: string;
  message: string;
  progress: number;
  synced_games: number;
  synced_achievements: number;
  error: string;
  data_version: number;
  auto_sync_enabled?: boolean;
  last_auto_check?: string;
  recent_unlocks?: UnlockEvent[];
}

export interface LocalSteamAccount {
  steam_id64: string;
  account_name: string;
  persona_name: string;
  most_recent: boolean;
}

export interface SteamConnectionInfo {
  steam_id64: string;
  persona_name: string;
  auth_mode: string;
  has_api_key: boolean;
  has_active_session: boolean;
  last_sync: string;
  steam_client_detected: boolean;
  local_accounts: LocalSteamAccount[];
}

export interface ConnectorInfo {
  source_id: string;
  display_name: string;
  is_available: boolean;
  requires_credentials: boolean;
  is_configured: boolean;
}

export interface DashboardStats {
  total_games: number;
  installed_count: number;
  total_hours: number;
  platinum_count: number;
  playing_count: number;
  completed_count: number;
  total_achievements: number;
  unlocked_achievements: number;
  avg_completion_pct: number;
  by_platform: Record<string, { count: number; hours: number; platinums: number }>;
  recent_games: Game[];
  playing_games: Game[];
  platinum_games: Game[];
  focused_achievements: FocusedAchievementItem[];
}

export interface UserProfile {
  nickname: string;
  title_badge: string;
  bio: string;
  avatar_url: string;
  banner_url: string;
  accent_color: string;
  secondary_color: string;
}

export interface StoreDeal {
  appid: number;
  title: string;
  discount_pct: number;
  original_price_cents: number;
  final_price_cents: number;
  original_price: string;
  final_price: string;
  header_url: string;
  poster_url: string;
  review_percent: number | null;
  review_label: string;
  short_description: string;
  store_url: string;
  steamdb_url: string;
  historical_low_brl: string | null;
  historical_low_date: string | null;
  is_historical_low: boolean;
}

export interface WishlistItem {
  appid: number;
  title: string;
  header_url: string;
  poster_url: string;
  dominant_color: string;
  final_price: string;
  original_price: string;
  discount_pct: number;
  is_historical_low: boolean;
  synced_to_steam: boolean;
  added_at: string;
}

export interface StoreReviewSummary {
  percent: number;
  total: number;
  label: string;
}

export interface StoreAppDetail {
  appid: number;
  title: string;
  short_description: string;
  about_the_game: string;
  header_url: string;
  poster_url: string;
  background_url: string;
  dominant_color: string;
  developers: string[];
  publishers: string[];
  genres: string[];
  categories: string[];
  release_date: string;
  coming_soon: boolean;
  is_free: boolean;
  original_price: string;
  final_price: string;
  discount_pct: number;
  historical_low_brl: string | null;
  historical_low_date: string | null;
  is_historical_low: boolean;
  metacritic_score: number | null;
  metacritic_url: string;
  recent_reviews: StoreReviewSummary | null;
  overall_reviews: StoreReviewSummary | null;
  screenshots: { id: number; thumb: string; full: string }[];
  movies: { id: number; name: string; thumbnail: string; mp4_url: string; hls_url: string }[];
  pc_requirements: { minimum: string; recommended: string };
  store_url: string;
  steamdb_url: string;
}

export interface ReleaseGameItem {
  appid: number;
  title: string;
  date_iso: string;
  date_label: string;
  timestamp: number;
  is_coming_soon: boolean;
  is_featured: boolean;
  price: string;
  discount_pct: number;
  header_url: string;
  poster_url: string;
  developer: string;
  short_description: string;
  review_percent: number | null;
  store_url: string;
  releases_url: string;
}

export interface ReleaseCalendarDay {
  date_iso: string;
  day_number: string;
  month_short: string;
  year: number;
  weekday: string;
  is_today: boolean;
  games: ReleaseGameItem[];
}

export interface ReleaseCalendarResponse {
  today_iso: string;
  upcoming_days: ReleaseCalendarDay[];
  recent_days: ReleaseCalendarDay[];
  tba_games: ReleaseGameItem[];
}

export interface PsnConnectionInfo {
  connected: boolean;
  online_id: string;
  auth_mode: string;
  has_npsso: boolean;
  last_sync: string;
}

export interface CloudStatus {
  authenticated: boolean;
  user_id: string;
  username: string;
  email: string;
  is_public: boolean;
  last_published: string;
}

export interface PublicGameCard {
  title: string;
  platform_label: string;
  source: string;
  external_id: string;
  playtime_hours: number;
  progress_pct: number;
  is_platinum: boolean;
  unlocked_achievements: number;
  total_achievements: number;
  cover_url: string;
  dominant_color: string;
}

export interface PublicProfileSummary {
  id: string;
  username: string;
  nickname: string;
  title_badge: string;
  avatar_url: string;
  accent_color: string;
  total_games: number;
  total_hours: number;
  platinum_count: number;
  unlocked_achievements: number;
  updated_at?: string;
}

export interface PublicProfileDetail extends PublicProfileSummary {
  bio: string;
  banner_url: string;
  secondary_color: string;
  is_public: boolean;
  total_achievements: number;
  favorite_games: PublicGameCard[];
  platinum_games: PublicGameCard[];
  recent_games: PublicGameCard[];
}

export interface BootstrapResponse {
  games: Game[];
  stats: DashboardStats;
  profile: UserProfile;
  wishlist_appids: number[];
  has_mock_games: boolean;
  platforms: string[];
  sync: SyncState;
  connectors: ConnectorInfo[];
  steam: SteamConnectionInfo;
  psn?: PsnConnectionInfo;
  cloud?: CloudStatus;
  backups_count: number;
}

export interface HardwareSpecs {
  cpu_name: string;
  cpu_cores: number;
  cpu_threads: number;
  ram_gb: number;
  gpu_name: string;
  gpu_vendor: string;
  vram_gb: number;
  recommended_tier: 'low' | 'mid' | 'high';
  recommended_tier_label: string;
  has_nvidia_smi: boolean;
}

export interface TelemetryLiveSnapshot {
  enabled: boolean;
  recording: boolean;
  recording_seconds: number;
  fps: number | null;
  low_1_pct: number | null;
  frametime_ms: number | null;
  gpu_usage: number;
  gpu_temp: number | null;
  cpu_usage: number;
  vram_used_mb: number;
  vram_total_mb: number;
  ram_used_gb: number;
  ram_total_gb: number;
  active_game_id: number | null;
  active_game_title: string;
  presentmon_available: boolean;
  presentmon_needs_admin?: boolean;
  gpu_name: string;
  cpu_name: string;
}

export interface TelemetrySessionRecord {
  id: number;
  game_id: number;
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  avg_fps: number | null;
  low_1_pct: number | null;
  avg_frametime_ms: number | null;
  avg_gpu_usage: number | null;
  max_gpu_temp: number | null;
  avg_cpu_usage: number | null;
  peak_vram_mb: number | null;
  peak_ram_mb: number | null;
  preset_applied: string;
  samples: { t: number; fps: number | null; gpu: number; cpu: number; vram: number }[];
}

export interface OverlayConfig {
  visible: boolean;
  position: 'top-left' | 'top-right' | 'top-bar' | 'bottom-left';
  opacity: number;
  showFps: boolean;
  showGpu: boolean;
  showCpu: boolean;
  showVram: boolean;
  showRam: boolean;
}

export interface AppUpdateState {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error';
  version: string;
  percent: number;
  message: string;
}

declare global {
  interface Window {
    trophyhubDesktop?: {
      backendUrl: string;
      localToken?: string;
      steamLoginPopup: () => Promise<{
        ok: boolean;
        steam_id64?: string;
        access_token?: string;
        persona_name?: string;
        cancelled?: boolean;
      }>;
      clearSteamSession: () => Promise<{ cleared: boolean }>;
      psnLoginPopup?: () => Promise<{
        ok: boolean;
        online_id?: string;
        message?: string;
        cancelled?: boolean;
      }>;
      savePsnSession?: (payload: {
        npsso: string;
        online_id?: string;
        auth_mode?: string;
      }) => Promise<{ saved: boolean }>;
      clearPsnSession?: () => Promise<{ cleared: boolean }>;
      openExternal: (url: string) => Promise<{ opened: boolean }>;
      overlayGetConfig?: () => Promise<OverlayConfig>;
      overlayToggle?: (forceState?: boolean) => Promise<OverlayConfig>;
      overlayUpdateConfig?: (patch: Partial<OverlayConfig>) => Promise<OverlayConfig>;
      onOverlayConfig?: (cb: (cfg: OverlayConfig) => void) => () => void;
      updaterGetStatus?: () => Promise<AppUpdateState>;
      updaterCheck?: () => Promise<AppUpdateState>;
      updaterStartDownload?: () => Promise<AppUpdateState>;
      updaterInstallNow?: () => Promise<{ ok: boolean }>;
      onUpdaterStatus?: (cb: (st: AppUpdateState) => void) => () => void;
    };
  }
}

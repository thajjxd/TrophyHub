import type { Game } from './types';
import { resolveCoverUrl } from './api';

/**
 * Retorna a cadeia de URLs em alta resolução da CDN da Steam para o Hero Full-Bleed
 * (library_hero.jpg), com fallback seguro para o cache local caso o jogo não possua
 * ou seja um jogo manual de console.
 */
export function getGameHeroCandidates(game: Game): string[] {
  const urls: string[] = [];
  if (game.hero_url) {
    urls.push(game.hero_url);
  }
  if (game.source === 'steam' && /^\d+$/.test(game.external_id)) {
    urls.push(
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.external_id}/library_hero.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.external_id}/library_hero.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.external_id}/page_bg_generated_v6b.jpg`
    );
  }
  const localCover = resolveCoverUrl(game.cover_api_url);
  if (localCover) {
    urls.push(localCover);
  }
  return urls;
}

/**
 * Retorna a URL do logo transparente oficial do jogo (Steam logo.png ou Sony LOGO).
 */
export function getGameLogoCandidates(game: Game): string[] {
  const urls: string[] = [];
  if (game.logo_url) {
    urls.push(game.logo_url);
  }
  if (game.source === 'steam' && /^\d+$/.test(game.external_id)) {
    urls.push(
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.external_id}/logo.png`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.external_id}/logo.png`
    );
  }
  return urls;
}

/**
 * Retorna a URL de pôster vertical (2:3) em alta resolução (priorizando cache offline
 * local ou library_600x900_2x.jpg da CDN da Steam).
 */
export function getGamePosterUrl(game: Game): string {
  const localCover = resolveCoverUrl(game.cover_api_url);
  if (localCover) return localCover;
  if (game.source === 'steam' && /^\d+$/.test(game.external_id)) {
    return `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.external_id}/library_600x900_2x.jpg`;
  }
  return '';
}

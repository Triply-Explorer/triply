import { z } from 'zod';
import type { Attribution } from '../../types/weather.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { type HttpJsonOptions, getJson } from '../httpJson.js';

const PROVIDER = 'Unsplash';
const SEARCH_URL = 'https://api.unsplash.com/search/photos';
export const UNSPLASH_MAX_IMAGES = 5;
/** API guideline: links back to Unsplash carry utm_source (application name) and utm_medium=referral. */
export const UNSPLASH_UTM_SOURCE = 'triply';

const httpsOn = (host: RegExp) => z.url({ protocol: /^https$/, hostname: host });
const unsplashPage = httpsOn(/^unsplash\.com$/);

const photoSchema = z.object({
  id: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  blur_hash: z.string().nullish(),
  description: z.string().nullish(),
  alt_description: z.string().nullish(),
  // Hotlinking is required: these URLs are returned as-is, never re-hosted.
  urls: z.object({ regular: httpsOn(/^images\.unsplash\.com$/), small: httpsOn(/^images\.unsplash\.com$/) }),
  links: z.object({ html: unsplashPage, download_location: httpsOn(/^api\.unsplash\.com$/) }),
  user: z.object({ name: z.string().min(1), username: z.string().min(1), links: z.object({ html: unsplashPage }) }),
});

export const unsplashSearchSchema = z.object({ total: z.number().int().nonnegative(), results: z.array(photoSchema) });

export interface UnsplashPhoto {
  id: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  color: string | null;
  blurHash: string | null;
  description: string | null;
  photographerName: string;
  photographerUsername: string;
  photographerUrl: string;
  photoUrl: string;
}

export const UNSPLASH_ATTRIBUTION: Attribution = {
  provider: 'Unsplash',
  text: 'Photos provided by Unsplash',
  url: withUtm('https://unsplash.com/'),
  license: 'Unsplash License',
  licenseUrl: 'https://unsplash.com/license',
};

export function withUtm(link: string): string {
  const url = new URL(link);
  url.searchParams.set('utm_source', UNSPLASH_UTM_SOURCE);
  url.searchParams.set('utm_medium', 'referral');
  return url.toString();
}

export function buildSearchUrl(query: string, perPage = UNSPLASH_MAX_IMAGES): URL {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    query,
    per_page: String(perPage),
    orientation: 'landscape',
    content_filter: 'high',
    order_by: 'relevant',
  }).toString();
  return url;
}

/** Up to 5 landscape photos for a search text. The key goes in the Authorization header, never the URL. */
export async function searchPhotos(query: string, accessKey: string, options: HttpJsonOptions = {}): Promise<UnsplashPhoto[]> {
  const body = await getJson(PROVIDER, buildSearchUrl(query), {
    ...options,
    headers: { Authorization: `Client-ID ${accessKey}`, 'Accept-Version': 'v1' },
  });
  const parsed = unsplashSearchSchema.safeParse(body);
  if (!parsed.success) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }
  return parsed.data.results.slice(0, UNSPLASH_MAX_IMAGES).map((photo) => ({
    id: photo.id,
    url: photo.urls.regular,
    thumbnailUrl: photo.urls.small,
    width: photo.width,
    height: photo.height,
    color: photo.color ?? null,
    blurHash: photo.blur_hash ?? null,
    description: photo.alt_description?.trim() || photo.description?.trim() || null,
    photographerName: photo.user.name,
    photographerUsername: photo.user.username,
    photographerUrl: withUtm(photo.user.links.html),
    photoUrl: withUtm(photo.links.html),
  }));
}

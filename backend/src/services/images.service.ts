import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import { ExternalServiceError } from '../integrations/externalServiceError.js';
import { UNSPLASH_ATTRIBUTION, type UnsplashPhoto, searchPhotos } from '../integrations/unsplash/unsplash.client.js';
import type { DestinationImage, ImagesMeta } from '../types/destinationExtras.js';
import { TtlCache } from '../utils/ttlCache.js';

/** Short cache: keeps within the 50 req/h demo limit; image files themselves are always hotlinked. */
export const IMAGES_CACHE_TTL_MS = 60 * 60 * 1000;
export const IMAGES_CACHE_MAX_ENTRIES = 300;

const cache = new TtlCache<UnsplashPhoto[]>(IMAGES_CACHE_TTL_MS, IMAGES_CACHE_MAX_ENTRIES);

export function clearImagesCache(): void {
  cache.clear();
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Up to 5 Unsplash photos of a destination, or null for an unknown slug. Images are decorative:
 * a missing key or a provider failure answers an empty list (meta.unsplash says why).
 */
export async function getDestinationImages(slug: string): Promise<{ images: DestinationImage[]; meta: ImagesMeta } | null> {
  const city = await prisma.city.findUnique({ where: { slug }, select: { slug: true, name: true, country: { select: { name: true } } } });
  if (city === null) {
    return null;
  }

  const accessKey = env.UNSPLASH_ACCESS_KEY;
  if (!accessKey) {
    return { images: [], meta: { unsplash: 'not_configured', attribution: [] } };
  }

  const query = `${city.name} ${city.country.name}`;
  let photos: UnsplashPhoto[];
  try {
    photos = await cache.getOrLoad(query, () => searchPhotos(query, accessKey));
  } catch (error) {
    if (!(error instanceof ExternalServiceError)) throw error;
    console.warn(error.message);
    return { images: [], meta: { unsplash: 'unavailable', attribution: [] } };
  }

  const images = photos.map(
    (photo): DestinationImage => ({
      id: photo.id,
      provider: 'unsplash',
      url: photo.url,
      thumbnailUrl: photo.thumbnailUrl,
      altText: capitalize(photo.description ?? `${city.name}, ${city.country.name}`),
      width: photo.width,
      height: photo.height,
      color: photo.color,
      blurHash: photo.blurHash,
      attribution: `Photo by ${photo.photographerName} on Unsplash`,
      license: 'Unsplash License',
      sourceUrl: photo.photoUrl,
      photographer: { name: photo.photographerName, username: photo.photographerUsername, profileUrl: photo.photographerUrl },
    }),
  );
  return { images, meta: { unsplash: 'ok', attribution: images.length > 0 ? [{ ...UNSPLASH_ATTRIBUTION }] : [] } };
}

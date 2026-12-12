import { prisma } from '../config/database.js';
import { ExternalServiceError } from '../integrations/externalServiceError.js';
import { WIKIPEDIA_LICENSE, type WikipediaIntroduction, findCityIntroduction } from '../integrations/wikipedia/wikipedia.client.js';
import type { DestinationGuide, GuideMeta } from '../types/guide.js';
import { TtlCache } from '../utils/ttlCache.js';
import { describeDestination } from './destination.service.js';

/** Wikipedia introductions change rarely: cache verified matches (and "no match") for 24 hours. */
export const GUIDE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const GUIDE_CACHE_MAX_ENTRIES = 500;

const cache = new TtlCache<WikipediaIntroduction | null>(GUIDE_CACHE_TTL_MS, GUIDE_CACHE_MAX_ENTRIES);

/** Test helper: forget cached introductions. */
export function clearGuideCache(): void {
  cache.clear();
}

/**
 * City guide overview: the verified English Wikipedia introduction, or the curated database
 * description, or a generated sentence. Wikipedia failures never fail the request.
 * Returns null for an unknown slug.
 */
export async function getDestinationGuide(slug: string): Promise<{ guide: DestinationGuide; meta: GuideMeta } | null> {
  const city = await prisma.city.findUnique({
    where: { slug },
    select: {
      slug: true,
      name: true,
      localName: true,
      adminRegion: true,
      countryCode: true,
      latitude: true,
      longitude: true,
      description: true,
      wikidataId: true,
      country: { select: { name: true } },
    },
  });
  if (city === null) {
    return null;
  }

  let intro: WikipediaIntroduction | null = null;
  let status: GuideMeta['wikipedia'];
  try {
    intro = await cache.getOrLoad(`${city.slug}:${city.latitude.toFixed(4)},${city.longitude.toFixed(4)}`, () =>
      findCityIntroduction({
        name: city.name,
        localName: city.localName,
        adminRegion: city.adminRegion,
        countryName: city.country.name,
        latitude: city.latitude,
        longitude: city.longitude,
        wikidataId: city.wikidataId,
      }),
    );
    status = intro ? 'ok' : 'no_match';
  } catch (error) {
    if (!(error instanceof ExternalServiceError)) throw error;
    console.warn(error.message);
    status = 'unavailable';
  }

  const base = { id: city.slug, name: city.name, country: city.country.name, countryCode: city.countryCode };
  if (intro) {
    return {
      guide: {
        ...base,
        overview: { text: intro.text, source: 'wikipedia', sourceUrl: intro.url, title: intro.title, wikidataId: intro.wikidataId, language: 'en' },
      },
      meta: {
        wikipedia: status,
        attribution: [
          {
            provider: 'Wikipedia',
            text: `Excerpt from the Wikipedia article "${intro.title}", available under CC BY-SA 4.0`,
            url: intro.url,
            ...WIKIPEDIA_LICENSE,
          },
        ],
      },
    };
  }

  return {
    guide: {
      ...base,
      overview: {
        text: describeDestination(city.description, city.name, city.country.name),
        source: city.description === null ? 'generated' : 'curated',
        sourceUrl: null,
        title: null,
        wikidataId: city.wikidataId,
        language: 'en',
      },
    },
    meta: { wikipedia: status, attribution: [] },
  };
}

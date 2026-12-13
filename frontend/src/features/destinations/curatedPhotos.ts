import type { DestinationPhoto } from './media.ts'

/**
 * Hand-picked landmark photos for major destinations, from Wikimedia Commons (hotlinked at
 * Commons' standard thumbnail widths). Each one shows a landmark of the city itself: the
 * Unsplash search ("<city> <country>") sometimes returns a nearby town instead (Antalya →
 * the Alanya lighthouse). Author and licence come from each file's Commons page (checked
 * December 2026) and are shown next to the photo.
 */

interface CuratedSource {
  /** "<hash>/<url-encoded file name>", as in upload.wikimedia.org/wikipedia/commons/<path>. */
  path: string
  /** Commons file page (credit link). */
  page: string
  altText: string
  author: string
  license: string
  licenseUrl: string | null
  /** CSS object-position, so the landmark stays inside a wide crop. */
  position?: string
}

const SOURCES: Record<string, CuratedSource> = {
  antalya: {
    path: '7/75/Antalya_kalei%C3%A7i_2.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Antalya_kalei%C3%A7i_2.jpg',
    altText: 'The old harbour of Kaleiçi, Antalya',
    author: 'REHBER0770',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  },
  istanbul: {
    path: '4/4a/Hagia_Sophia_%28228968325%29.jpeg',
    page: 'https://commons.wikimedia.org/wiki/File:Hagia_Sophia_(228968325).jpeg',
    altText: 'Hagia Sophia, Istanbul',
    author: 'Adli Wahid',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
  },
  izmir: {
    path: '2/2e/Izmir_square_clock_tower.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Izmir_square_clock_tower.jpg',
    altText: 'The Clock Tower on Konak Square, Izmir',
    author: 'Sailko',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
    position: 'center 22%',
  },
  kayseri: {
    path: '9/94/Mount_Erciyes_%28Argaeus%29%2C_Turkey_%2831870998063%29_%28cropped%29.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Mount_Erciyes_(Argaeus),_Turkey_(31870998063)_(cropped).jpg',
    altText: 'Mount Erciyes above Kayseri',
    author: 'Carole Raddato',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0',
  },
  budapest: {
    path: '9/99/Hungarian_Parliament_Building_from_across_the_Danube%2C_2025-01-11.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Hungarian_Parliament_Building_from_across_the_Danube,_2025-01-11.jpg',
    altText: 'The Hungarian Parliament Building on the Danube, Budapest',
    author: 'Kilyann Le Hen',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
  },
  paris: {
    path: '8/85/Tour_Eiffel_Wikimedia_Commons_%28cropped%29.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Tour_Eiffel_Wikimedia_Commons_(cropped).jpg',
    altText: 'The Eiffel Tower, Paris',
    author: 'Benh Lieu Song',
    license: 'Public domain',
    licenseUrl: null,
    position: 'center 35%',
  },
  rome: {
    path: 'd/de/Colosseo_2020.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Colosseo_2020.jpg',
    altText: 'The Colosseum, Rome',
    author: 'FeaturedPics',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  },
}

function thumbnail(path: string, width: number): string {
  const file = path.slice(path.lastIndexOf('/') + 1)
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/${width}px-${file}`
}

/** The curated landmark photo of a destination, or null when it has none. */
export function curatedPhoto(slug: string): DestinationPhoto | null {
  const source = Object.hasOwn(SOURCES, slug) ? SOURCES[slug] : undefined
  if (source === undefined) return null
  return {
    id: `commons-${slug}`,
    provider: 'wikimedia',
    url: thumbnail(source.path, 960),
    thumbnailUrl: thumbnail(source.path, 330),
    altText: source.altText,
    color: null,
    photographer: source.author,
    photographerUrl: source.page,
    sourceUrl: source.page,
    license: source.license,
    licenseUrl: source.licenseUrl,
    position: source.position ?? null,
  }
}

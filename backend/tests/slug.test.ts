import { describe, expect, it } from 'vitest';
import {
  FRONTEND_DESTINATION_SLUGS,
  MAX_SLUG_LENGTH,
  SlugGenerationError,
  citySlugCandidates,
  compareSlugPriority,
  generateCitySlug,
  isValidSlug,
  slugifyLatin,
  type CitySlugInput,
} from '../src/utils/slug.js';

const none = () => false;
const takenFrom = (...slugs: string[]) => {
  const set = new Set(slugs);
  return (slug: string) => set.has(slug);
};

describe('slugifyLatin', () => {
  it.each([
    ['Rio de Janeiro', 'rio-de-janeiro'],
    ['İzmir', 'izmir'],
    ['IZMIR', 'izmir'],
    ['Çeşme', 'cesme'],
    ['São Paulo', 'sao-paulo'],
    ['München', 'munchen'],
    ['Łódź', 'lodz'],
    ['Tromsø', 'tromso'],
    ['Washington, D.C.', 'washington-d-c'],
    ["Xi'an", 'xian'],
    ['St. John’s', 'st-johns'],
    ['  New   York  ', 'new-york'],
    ['--Cape--Town--', 'cape-town'],
    ['Ho Chi Minh City', 'ho-chi-minh-city'],
  ])('%s → %s', (input, expected) => {
    expect(slugifyLatin(input)).toBe(expected);
  });

  it.each(['東京', 'Москва', '!!!', '   ', ''])('returns null when nothing usable remains: %j', (input) => {
    expect(slugifyLatin(input)).toBeNull();
  });

  it('keeps the Latin part of mixed-script names', () => {
    expect(slugifyLatin('Tokyo 東京')).toBe('tokyo');
  });

  it('truncates without leaving a trailing hyphen', () => {
    const slug = slugifyLatin('a'.repeat(49) + ' b', 50);
    expect(slug).toBe('a'.repeat(49));
    expect(isValidSlug(slug)).toBe(true);
  });

  it('rejects non-string input', () => {
    expect(() => slugifyLatin(undefined as unknown as string)).toThrow(TypeError);
  });
});

describe('isValidSlug', () => {
  it.each(['izmir', 'new-york', 'paris-texas-us', 'city-1850147', 'a1'])('accepts %s', (slug) => {
    expect(isValidSlug(slug)).toBe(true);
  });

  it.each(['', 'Izmir', 'new--york', '-paris', 'paris-', 'são-paulo', 'new york', 'a_b', 'a'.repeat(101), 42, null])(
    'rejects %j',
    (slug) => {
      expect(isValidSlug(slug)).toBe(false);
    },
  );
});

describe('frontend destination slug compatibility', () => {
  const frontendCities: [string, string, string][] = [
    ['Istanbul', 'TR', 'istanbul'],
    ['İzmir', 'TR', 'izmir'],
    ['Paris', 'FR', 'paris'],
    ['Rome', 'IT', 'rome'],
    ['London', 'GB', 'london'],
    ['Tokyo', 'JP', 'tokyo'],
    ['Kyoto', 'JP', 'kyoto'],
    ['New York', 'US', 'new-york'],
    ['Rio de Janeiro', 'BR', 'rio-de-janeiro'],
    ['Cape Town', 'ZA', 'cape-town'],
    ['Sydney', 'AU', 'sydney'],
    ['Cairo', 'EG', 'cairo'],
  ];

  it('lists exactly the 12 existing frontend IDs, all valid and unique', () => {
    expect(FRONTEND_DESTINATION_SLUGS).toHaveLength(12);
    expect(new Set(FRONTEND_DESTINATION_SLUGS).size).toBe(12);
    for (const slug of FRONTEND_DESTINATION_SLUGS) expect(isValidSlug(slug)).toBe(true);
  });

  it.each(frontendCities)('%s (%s) generates %s', (name, countryCode, expected) => {
    expect(generateCitySlug({ name, countryCode }, none)).toBe(expected);
    expect(FRONTEND_DESTINATION_SLUGS).toContain(expected);
  });

  it('can seed every frontend slug as a curated slug in one batch', () => {
    const taken = new Set<string>();
    for (const [name, countryCode, slug] of frontendCities) {
      const result = generateCitySlug({ name, countryCode, curatedSlug: slug }, (s) => taken.has(s));
      taken.add(result);
    }
    expect([...taken].sort()).toEqual([...FRONTEND_DESTINATION_SLUGS].sort());
  });
});

describe('citySlugCandidates', () => {
  it('orders candidates: name, name-country, name-admin-country, name-geonamesId', () => {
    expect(
      citySlugCandidates({ name: 'Paris', countryCode: 'US', adminRegion: 'Texas', geonamesId: 123 }),
    ).toEqual(['paris', 'paris-us', 'paris-texas-us', 'paris-123']);
  });

  it('skips the admin-region candidate when the region has the same name as the city', () => {
    expect(citySlugCandidates({ name: 'Sinop', countryCode: 'TR', adminRegion: 'Sinop', geonamesId: 739600 })).toEqual([
      'sinop',
      'sinop-tr',
      'sinop-739600',
    ]);
  });

  it('skips candidates whose data is missing', () => {
    expect(citySlugCandidates({ name: 'Valencia', countryCode: 'VE' })).toEqual(['valencia', 'valencia-ve']);
  });

  it('uses city-<geonamesId> for names without Latin characters', () => {
    expect(citySlugCandidates({ name: '東京', countryCode: 'JP', geonamesId: 1850147 })).toEqual([
      'city-1850147',
    ]);
  });

  it('keeps every candidate within the maximum slug length', () => {
    const candidates = citySlugCandidates({
      name: 'x'.repeat(300),
      countryCode: 'US',
      adminRegion: 'y'.repeat(300),
      geonamesId: 2_147_483_647,
    });
    for (const candidate of candidates) {
      expect(candidate.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
      expect(isValidSlug(candidate)).toBe(true);
    }
  });
});

describe('generateCitySlug — collisions', () => {
  it('gives the first city the short slug and disambiguates the next ones deterministically', () => {
    const taken = new Set<string>();
    const assign = (input: CitySlugInput) => {
      const slug = generateCitySlug(input, (s) => taken.has(s));
      taken.add(slug);
      return slug;
    };

    expect(assign({ name: 'Paris', countryCode: 'FR', adminRegion: 'Île-de-France', geonamesId: 10 })).toBe('paris');
    expect(assign({ name: 'Paris', countryCode: 'US', adminRegion: 'Texas', geonamesId: 20 })).toBe('paris-us');
    expect(assign({ name: 'Paris', countryCode: 'US', adminRegion: 'Kentucky', geonamesId: 30 })).toBe(
      'paris-kentucky-us',
    );
    expect(assign({ name: 'Paris', countryCode: 'US', geonamesId: 40 })).toBe('paris-40');
  });

  it('is deterministic: the same input and the same taken set give the same slug', () => {
    const input = { name: 'Valencia', countryCode: 'VE', adminRegion: 'Carabobo', geonamesId: 99 };
    const isTaken = takenFrom('valencia', 'valencia-ve');
    expect(generateCitySlug(input, isTaken)).toBe('valencia-carabobo-ve');
    expect(generateCitySlug(input, isTaken)).toBe('valencia-carabobo-ve');
  });

  it('throws instead of inventing a random suffix when every candidate is taken', () => {
    expect(() => generateCitySlug({ name: 'Springfield', countryCode: 'US' }, takenFrom('springfield', 'springfield-us'))).toThrow(
      SlugGenerationError,
    );
  });

  it('throws for a non-Latin name without a GeoNames ID or curated slug', () => {
    expect(() => generateCitySlug({ name: '東京', countryCode: 'JP' }, none)).toThrow(/curated slug/);
  });

  it('uses the GeoNames fallback for a non-Latin name', () => {
    expect(generateCitySlug({ name: 'Москва', countryCode: 'RU', geonamesId: 524901 }, none)).toBe('city-524901');
  });
});

describe('generateCitySlug — stability and curated slugs', () => {
  it('returns the stored slug unchanged after a rename', () => {
    expect(
      generateCitySlug({ name: 'İzmir Metropolitan Municipality', countryCode: 'TR', existingSlug: 'izmir' }, () => true),
    ).toBe('izmir');
  });

  it('rejects an invalid stored slug', () => {
    expect(() => generateCitySlug({ name: 'Izmir', countryCode: 'TR', existingSlug: 'İzmir' }, none)).toThrow(
      SlugGenerationError,
    );
  });

  it('uses a curated slug as given', () => {
    expect(generateCitySlug({ name: '東京', countryCode: 'JP', curatedSlug: 'tokyo' }, none)).toBe('tokyo');
  });

  it('rejects an invalid or already used curated slug', () => {
    expect(() => generateCitySlug({ name: 'Tokyo', countryCode: 'JP', curatedSlug: 'Tokyo!' }, none)).toThrow(
      SlugGenerationError,
    );
    expect(() => generateCitySlug({ name: 'Tokyo', countryCode: 'JP', curatedSlug: 'tokyo' }, takenFrom('tokyo'))).toThrow(
      /already in use/,
    );
  });
});

describe('generateCitySlug — invalid input', () => {
  it.each([
    [{ name: '   ', countryCode: 'TR' }],
    [{ name: 'Izmir', countryCode: 'tr' }],
    [{ name: 'Izmir', countryCode: 'TUR' }],
    [{ name: 'Izmir', countryCode: 'TR', geonamesId: 0 }],
    [{ name: 'Izmir', countryCode: 'TR', geonamesId: -5 }],
    [{ name: 'Izmir', countryCode: 'TR', geonamesId: 1.5 }],
  ])('rejects %j', (input) => {
    expect(() => generateCitySlug(input, none)).toThrow(SlugGenerationError);
  });
});

describe('compareSlugPriority', () => {
  it('sorts by population (desc), then GeoNames ID (asc), then name', () => {
    const cities = [
      { name: 'Paris', population: 25_000, geonamesId: 3 },
      { name: 'Paris', population: null, geonamesId: 1 },
      { name: 'Paris', population: 2_100_000, geonamesId: 9 },
      { name: 'Paris', population: 25_000, geonamesId: 2 },
    ];
    expect([...cities].sort(compareSlugPriority).map((c) => c.geonamesId)).toEqual([9, 2, 3, 1]);
  });
});

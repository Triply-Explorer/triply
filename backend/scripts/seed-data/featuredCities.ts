/**
 * Curated input for the 12 featured destinations (tier 1, data-sourcing-strategy §4.1).
 *
 * Only these facts are curated here:
 * - `slug`: the frontend destination id; it must never change.
 * - `name`: the English display name the frontend uses.
 * - `geonamesId`: looked up in the GeoNames cities15000 dump. The build script refuses to
 *   continue if the id is missing there or belongs to another country.
 * - `description`: original short text written for Triply (not copied from any source).
 * - `continent`: only where the city's continent differs from its country's
 *   (database-architecture §5.3).
 *
 * Coordinates, time zone, region and local spelling come from GeoNames, never from here.
 */
import type { SeedContinent } from '../../src/seed/catalogSeedData.js';

export interface FeaturedCityInput {
  slug: string;
  name: string;
  countryCode: string;
  geonamesId: number;
  description: string;
  continent?: SeedContinent;
}

export const FEATURED_CITIES: readonly FeaturedCityInput[] = [
  {
    slug: 'istanbul',
    name: 'Istanbul',
    countryCode: 'TR',
    geonamesId: 745044,
    // Transcontinental country (GeoNames: Asia). The city centre lies west of the Bosphorus.
    continent: 'EUROPE',
    description:
      'Straddling the Bosphorus between Europe and Asia, Istanbul layers Byzantine and Ottoman landmarks, busy bazaars and ferry-linked waterfront neighbourhoods.',
  },
  {
    slug: 'izmir',
    name: 'Izmir',
    countryCode: 'TR',
    geonamesId: 311046,
    description:
      'A relaxed port city on the Aegean coast, known for its palm-lined seafront promenade, the historic Kemeraltı market and day trips to ancient Ephesus.',
  },
  {
    slug: 'paris',
    name: 'Paris',
    countryCode: 'FR',
    geonamesId: 2988507,
    description:
      'France’s capital on the Seine, celebrated for world-class museums, café culture, grand boulevards and landmarks such as the Eiffel Tower.',
  },
  {
    slug: 'rome',
    name: 'Rome',
    countryCode: 'IT',
    geonamesId: 3169070,
    description:
      'Italy’s capital, where ancient ruins such as the Colosseum and the Forum sit beside Renaissance piazzas, Baroque fountains and lively trattorias.',
  },
  {
    slug: 'london',
    name: 'London',
    countryCode: 'GB',
    geonamesId: 2643743,
    description:
      'The UK’s capital on the River Thames, combining royal heritage, free national museums, diverse neighbourhoods and a vast theatre scene.',
  },
  {
    slug: 'tokyo',
    name: 'Tokyo',
    countryCode: 'JP',
    geonamesId: 1850147,
    description:
      'Japan’s vast capital, mixing neon-lit districts with quiet shrines and gardens, efficient rail travel and an exceptional food scene.',
  },
  {
    slug: 'kyoto',
    name: 'Kyoto',
    countryCode: 'JP',
    geonamesId: 1857910,
    description:
      'Japan’s former imperial capital, home to a great many Buddhist temples and Shinto shrines, traditional wooden townhouses and seasonal gardens.',
  },
  {
    slug: 'new-york',
    name: 'New York',
    countryCode: 'US',
    geonamesId: 5128581,
    description:
      'A fast-paced city of five boroughs, known for its skyline, Central Park, Broadway theatres and neighbourhoods shaped by people from around the world.',
  },
  {
    slug: 'rio-de-janeiro',
    name: 'Rio de Janeiro',
    countryCode: 'BR',
    geonamesId: 3451190,
    description:
      'A Brazilian city set between forested mountains and the Atlantic, famous for Copacabana and Ipanema beaches, Sugarloaf Mountain and Carnival.',
  },
  {
    slug: 'cape-town',
    name: 'Cape Town',
    countryCode: 'ZA',
    geonamesId: 3369157,
    description:
      'A coastal city at the foot of Table Mountain, offering dramatic peninsula scenery, nearby winelands and a lively harbour waterfront.',
  },
  {
    slug: 'sydney',
    name: 'Sydney',
    countryCode: 'AU',
    geonamesId: 2147714,
    description:
      'Built around a sparkling harbour, Sydney is known for its Opera House, the Harbour Bridge and surf beaches such as Bondi.',
  },
  {
    slug: 'cairo',
    name: 'Cairo',
    countryCode: 'EG',
    geonamesId: 360630,
    description:
      'Egypt’s sprawling capital on the Nile, gateway to the Giza pyramids and home to historic Islamic Cairo and rich museum collections.',
  },
];

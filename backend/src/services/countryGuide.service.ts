/**
 * Country guide (GET /countries/:code): the country's facts, its largest destinations and its
 * curated dishes, read from the database only (no external call). null for an unknown code.
 */
import { prisma } from '../config/database.js';
import type { CountryGuide, CountryGuideCity, CountryGuideFood } from '../types/countryGuide.js';
import { continentLabel } from '../utils/continent.js';
import { flagEmoji } from '../utils/flagEmoji.js';

export const COUNTRY_GUIDE_CITY_LIMIT = 12;

export async function getCountryGuide(code: string): Promise<CountryGuide | null> {
  const countries = await prisma.$queryRaw<
    {
      code: string;
      name: string;
      continent: string | null;
      capital: string | null;
      currency_code: string | null;
      currency_name: string | null;
      languages: string[] | null;
      destination_count: number;
    }[]
  >`
    SELECT co.code, co.name, co.continent::text AS continent, co.capital, co.currency_code, co.currency_name,
           co.languages, (SELECT count(*)::int FROM cities c WHERE c.country_code = co.code) AS destination_count
    FROM countries co WHERE co.code = ${code}`;
  const country = countries[0];
  if (country === undefined) return null;

  const [cities, foods] = await Promise.all([
    prisma.$queryRaw<
      { slug: string; name: string; population: number | null; is_capital: boolean; is_featured: boolean; latitude: number; longitude: number }[]
    >`
      SELECT slug, name, population, is_capital, is_featured, latitude, longitude
      FROM cities WHERE country_code = ${code}
      ORDER BY population DESC NULLS LAST, is_capital DESC, name COLLATE "C", slug
      LIMIT ${COUNTRY_GUIDE_CITY_LIMIT}::int`,
    prisma.$queryRaw<
      { id: string; name: string; description: string; source_url: string | null; city_slug: string | null; city_name: string | null }[]
    >`
      SELECT f.id, f.name, f.description, f.source_url, c.slug AS city_slug, c.name AS city_name
      FROM local_foods f LEFT JOIN cities c ON c.id = f.city_id
      WHERE f.country_code = ${code}
      ORDER BY (f.city_id IS NOT NULL), c.name COLLATE "C" NULLS FIRST, f.name COLLATE "C"`,
  ]);

  return {
    code: country.code,
    name: country.name,
    continent: country.continent === null ? null : continentLabel(country.continent),
    destinationCount: country.destination_count,
    capital: country.capital,
    currency: country.currency_code === null ? null : { code: country.currency_code, name: country.currency_name },
    languages: country.languages ?? [],
    flagEmoji: flagEmoji(country.code),
    topDestinations: cities.map(
      (city): CountryGuideCity => ({
        id: city.slug,
        name: city.name,
        population: city.population,
        isCapital: city.is_capital,
        isFeatured: city.is_featured,
        latitude: city.latitude,
        longitude: city.longitude,
      }),
    ),
    localFoods: foods.map(
      (food): CountryGuideFood => ({
        id: food.id,
        name: food.name,
        description: food.description,
        city: food.city_slug === null ? null : { id: food.city_slug, name: food.city_name! },
        sourceUrl: food.source_url,
      }),
    ),
  };
}

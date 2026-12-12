import { Continent } from '../generated/prisma/enums.js';

/** Public labels (api-contract §6.1); the six non-Antarctic labels are confirmed by the frontend. */
export const CONTINENT_LABELS: Readonly<Record<Continent, string>> = {
  AFRICA: 'Africa',
  ANTARCTICA: 'Antarctica',
  ASIA: 'Asia',
  EUROPE: 'Europe',
  NORTH_AMERICA: 'North America',
  OCEANIA: 'Oceania',
  SOUTH_AMERICA: 'South America',
};

/** `continent` query parameter values (api-contract §5.1) → database enum. */
export const CONTINENT_QUERY_VALUES: Readonly<Record<string, Continent>> = {
  africa: Continent.AFRICA,
  antarctica: Continent.ANTARCTICA,
  asia: Continent.ASIA,
  europe: Continent.EUROPE,
  'north-america': Continent.NORTH_AMERICA,
  oceania: Continent.OCEANIA,
  'south-america': Continent.SOUTH_AMERICA,
};

export function continentLabel(continent: string): string {
  const label = CONTINENT_LABELS[continent as Continent];
  if (label === undefined) {
    throw new RangeError(`Unknown continent value: ${continent}`);
  }
  return label;
}

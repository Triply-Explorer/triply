import { normalizeSearchText } from './searchNormalization.js';

/**
 * Common English names and abbreviations that differ from the stored country name
 * ("Turkey" → Türkiye). Keys are normalized with normalizeSearchText; values are ISO alpha-2.
 */
const ALIASES: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ['Turkey', 'TR'],
      ['USA', 'US'], ['US', 'US'], ['U.S.', 'US'], ['U.S.A.', 'US'], ['America', 'US'], ['United States of America', 'US'],
      ['UK', 'GB'], ['U.K.', 'GB'], ['Great Britain', 'GB'], ['Britain', 'GB'], ['England', 'GB'], ['Scotland', 'GB'], ['Wales', 'GB'],
      ['Holland', 'NL'], ['The Netherlands', 'NL'],
      ['Czech Republic', 'CZ'], ['Ivory Coast', 'CI'], ['UAE', 'AE'], ['Korea', 'KR'],
      ['Russian Federation', 'RU'], ['Burma', 'MM'], ['Swaziland', 'SZ'], ['Cape Verde', 'CV'],
      ['Macedonia', 'MK'], ['East Timor', 'TL'],
    ] as const
  ).map(([alias, code]) => [normalizeSearchText(alias), code]),
);

const ALIAS_KEYS = Object.keys(ALIASES);
const MIN_PREFIX_LENGTH = 4;

/**
 * Country codes an (already normalized) query refers to through an alias: an exact alias,
 * or the beginning of one once at least 4 characters are typed ("turke" → TR).
 */
export function countryCodesForAlias(normalizedQuery: string): string[] {
  const codes = new Set<string>();
  for (const key of ALIAS_KEYS) {
    if (key === normalizedQuery || (normalizedQuery.length >= MIN_PREFIX_LENGTH && key.startsWith(normalizedQuery))) {
      codes.add(ALIASES[key]!);
    }
  }
  return [...codes].sort();
}

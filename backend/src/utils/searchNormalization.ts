import { assertString, foldLatinLetters, foldTurkishI } from './textFolding.js';

/**
 * Accents of Latin, Greek and Cyrillic letters after NFKD decomposition
 * (Unicode block "Combining Diacritical Marks").
 *
 * Only this block is removed. Marks from other scripts (Devanagari vowel signs, Arabic
 * harakat, Japanese dakuten, ...) carry meaning, so they are kept and recomposed with NFC.
 * Non-Latin search text is therefore preserved, not erased.
 */
const COMBINING_DIACRITICS_PATTERN = /[̀-ͯ]/g;

const WHITESPACE_RUN_PATTERN = /\s+/gu;

/**
 * Normalizes text for case-, accent- and whitespace-insensitive destination search.
 *
 * Apply it to BOTH the stored search column and the user's query. It never changes stored
 * display names: the result goes to `search_name` only.
 *
 *   "İzmir" → "izmir", "IZMIR" → "izmir", "São Paulo" → "sao paulo",
 *   "  New   York " → "new york", "東京" → "東京" (non-Latin text is kept).
 *
 * The same rules must be used by the frontend (docs/database-architecture.md §5.20).
 */
export function normalizeSearchText(text: string): string {
  assertString(text, 'normalizeSearchText');

  const folded = foldTurkishI(text)
    .normalize('NFKD')
    .replace(COMBINING_DIACRITICS_PATTERN, '')
    .toLowerCase();

  return foldLatinLetters(folded).normalize('NFC').replace(WHITESPACE_RUN_PATTERN, ' ').trim();
}

/**
 * Builds `cities.search_name` from the display name and the optional native spelling,
 * so that both "Tokyo" and "東京" find the same city. Duplicate parts are stored once.
 */
export function buildCitySearchName(name: string, localName?: string | null): string {
  const parts = [name, localName ?? '']
    .map((part) => normalizeSearchText(part))
    .filter((part) => part !== '');

  const unique = [...new Set(parts)];
  if (unique.length === 0 || normalizeSearchText(name) === '') {
    throw new RangeError('City name must contain at least one non-whitespace character');
  }

  return unique.join(' ');
}

/**
 * Substring match of a raw user query against an already-normalized search column.
 * An empty query (after normalization) matches everything.
 */
export function matchesSearchText(normalizedSearchName: string, rawQuery: string): boolean {
  const query = normalizeSearchText(rawQuery);
  return query === '' || normalizedSearchName.includes(query);
}

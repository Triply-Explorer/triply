/**
 * Low-level character folding shared by search normalization and slug generation.
 * Higher-level rules live in searchNormalization.ts and slug.ts.
 */

/**
 * Turkish dotted/dotless I. Generic lower-casing maps "I" to "i" and "İ" to "i̇"
 * (i + combining dot), and leaves "ı" untouched, so all three are mapped explicitly.
 */
const TURKISH_I_PATTERN = /[İIı]/g;

/**
 * Latin letters that Unicode decomposition (NFKD) does not split into base letter + accent.
 * Keys are lower case: folding is applied after lower-casing.
 */
const LATIN_LETTER_FOLDS: Readonly<Record<string, string>> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ħ: 'h',
};

const LATIN_LETTER_FOLD_PATTERN = /[ßæœøłđðþħ]/g;

export function foldTurkishI(text: string): string {
  return text.replace(TURKISH_I_PATTERN, 'i');
}

export function foldLatinLetters(lowerCaseText: string): string {
  return lowerCaseText.replace(LATIN_LETTER_FOLD_PATTERN, (letter) => LATIN_LETTER_FOLDS[letter] ?? letter);
}

export function assertString(value: unknown, functionName: string): asserts value is string {
  if (typeof value !== 'string') {
    throw new TypeError(`${functionName} expects a string`);
  }
}

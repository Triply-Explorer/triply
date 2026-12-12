/**
 * Flag emoji of an ISO 3166-1 alpha-2 code, computed from regional indicator symbols
 * ("TR" → 🇹🇷). Every assigned alpha-2 code (and XK, Kosovo) is a valid Unicode flag
 * sequence; anything that is not two letters A–Z gives null.
 */
export function flagEmoji(code: string): string | null {
  if (!/^[A-Z]{2}$/.test(code)) return null;
  return String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

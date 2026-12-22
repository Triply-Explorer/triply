/** "Postcard to Past Me" DTOs (My World): at most one postcard per user and stamped country. */

export interface Postcard {
  countryCode: string;
  /** The note to past me, 1–280 characters (Unicode code points). */
  note: string;
  /** Whether a photo is attached (GET /users/me/postcards/:countryCode/photo). */
  hasPhoto: boolean;
  /** Last change (ISO 8601, UTC); changes with the photo too, so it can tell copies apart. */
  updatedAt: string;
}

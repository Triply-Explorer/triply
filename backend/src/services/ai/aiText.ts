/** Small helpers shared by the Triply AI services. */
import { MAX_STOP_NAME_LENGTH, MAX_STOP_NOTE_LENGTH } from '../../validators/itinerary.validators.js';
import { distanceKm } from '../routeSuggestion.service.js';
import type { Candidate } from './aiCatalog.js';

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Model text made safe to show and store: no control characters, trimmed, at most `max` characters. */
export function cleanText(text: string, max: number): string {
  const clean = text.replace(CONTROL, '').replace(/[ \t]+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** A valid HH:MM or null (a wrong time is dropped, not guessed). */
export function cleanTime(value: string | null): string | null {
  return value !== null && TIME.test(value.trim()) ? value.trim() : null;
}

export const round1 = (value: number) => Math.round(value * 10) / 10;

interface Located {
  latitude: number | null;
  longitude: number | null;
}

/** Straight-line distance through consecutive located points (km, 1 decimal); null with fewer than 2. */
export function straightLineKm(points: Located[]): number | null {
  const located = points.filter(
    (point): point is { latitude: number; longitude: number } => point.latitude !== null && point.longitude !== null,
  );
  if (located.length < 2) return null;
  let total = 0;
  for (let i = 1; i < located.length; i++) total += distanceKm(located[i - 1]!, located[i]!);
  return round1(total);
}

/** The name a candidate gets as a stop. */
export const stopNameOf = (candidate: Candidate) => cleanText(candidate.name, MAX_STOP_NAME_LENGTH);

/**
 * The stored note of a stop made from a candidate: the AI's suggestion, the source's own
 * description (factual) and the data credit (OpenStreetMap requires attribution).
 */
export function stopNoteOf(candidate: Candidate, aiNote: string): string {
  const parts = [
    aiNote,
    candidate.description === null ? '' : cleanText(candidate.description, 600),
    candidate.category === 'local-food'
      ? 'Suggested by Triply AI · Dish from the Triply local food catalog'
      : `Suggested by Triply AI · Place data ${candidate.attribution}`,
  ].filter((part) => part !== '');
  return cleanText(parts.join('\n\n'), MAX_STOP_NOTE_LENGTH).replace(/ ?\n ?/g, '\n');
}

/**
 * Plain, data-derived guidance for an itinerary: which part of the day a stop belongs to and how
 * one might get around, judged only from Triply's own straight-line distances. Nothing here is a
 * fact about a place (no opening hours, prices, timetables or travel times); the wording says so.
 * The frontend has the same rules (features/ai/itineraryInsights.ts) so screen and PDF agree.
 */

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'anytime';

export const PART_OF_DAY_LABEL: Record<PartOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  anytime: 'Any time',
};

/** Before 12:00 morning, 12:00–16:59 afternoon, from 17:00 evening; no time: any time. */
export function partOfDay(startTime: string | null): PartOfDay {
  const match = startTime === null ? null : /^(\d{2}):(\d{2})$/.exec(startTime);
  if (match === null) return 'anytime';
  const hour = Number(match[1]);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

/**
 * The day's stops in sections, in visiting order. Sections follow the stops: a timed stop after
 * an untimed one does not move it, so the order the traveller chose is never changed.
 */
export function daySections<T extends { startTime: string | null }>(stops: T[]): { part: PartOfDay; stops: T[] }[] {
  const sections: { part: PartOfDay; stops: T[] }[] = [];
  for (const stop of stops) {
    const part = partOfDay(stop.startTime);
    const last = sections.at(-1);
    if (last !== undefined && last.part === part) last.stops.push(stop);
    else sections.push({ part, stops: [stop] });
  }
  return sections;
}

export type TravelMode = 'walk' | 'mixed' | 'transit';

/**
 * A distance-based suggestion for a day's straight-line route (km), or null without one.
 * Thresholds are deliberately cautious; real routes are longer than straight lines.
 */
export function travelHint(straightLineKm: number | null): { mode: TravelMode; text: string } | null {
  if (straightLineKm === null) return null;
  if (straightLineKm <= 3) {
    return { mode: 'walk', text: 'Stops are close together: most of the day can likely be done on foot.' };
  }
  if (straightLineKm <= 10) {
    return {
      mode: 'mixed',
      text: 'Walk between nearby stops and use local public transport or a taxi for the longer hops.',
    };
  }
  return {
    mode: 'transit',
    text: 'Stops are spread out: plan on public transport, a taxi or a car, and check routes locally.',
  };
}

/** Guidance for moving to another city (straight-line km). */
export function transferHint(straightLineKm: number): string {
  if (straightLineKm <= 60) return 'A short regional hop: a bus, a train or a car are all worth checking.';
  if (straightLineKm <= 700) return 'Check trains, coaches and driving times before you book.';
  return 'A long transfer: compare flights with overnight trains or coaches.';
}

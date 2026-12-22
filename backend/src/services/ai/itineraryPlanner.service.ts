/**
 * Triply AI trip planning: city suggestions for a country, a day-by-day itinerary for one or more
 * cities, and saving a generated itinerary as a new trip after the user confirmed the preview.
 *
 * The model only chooses and orders references to real data (aiCatalog.ts). Everything it
 * returns is checked here: unknown references, days outside the trip, stops in the wrong city,
 * duplicates and overfull days are dropped and listed in `skipped`, never saved.
 */
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { aiProvider, invalidOutput } from '../../integrations/anthropic/anthropic.client.js';
import type { Trip } from '../../types/trip.js';
import { AppError } from '../../utils/AppError.js';
import type {
  ApplyItineraryBody,
  CitySuggestionsBody,
  GenerateItineraryBody,
  Preferences,
} from '../../validators/ai.validators.js';
import { MAX_TRIP_NAME_LENGTH } from '../../validators/trip.validators.js';
import { dateOfDay, dayCountOf, insertStopsTx } from '../itinerary.service.js';
import { distanceKm } from '../routeSuggestion.service.js';
import { findTripFor, insertTripTx } from '../trip.service.js';
import {
  type Candidate,
  type CandidateCategory,
  type CandidateSet,
  type CityInfo,
  describeCandidates,
  loadCandidates,
  loadCities,
  loadCountry,
} from './aiCatalog.js';
import { cleanText, cleanTime, refNames, round1, stopNameOf, stopNoteOf, straightLineKm, withoutRefs } from './aiText.js';
import { ProposalStore } from './proposalStore.js';
import { CITY_SUGGESTION_SYSTEM, ITINERARY_SYSTEM, describePreferences } from './prompts.js';

/** Most stops Triply AI puts on one day (the itinerary itself allows 30). */
export const AI_MAX_STOPS_PER_DAY = 10;

// ---- Model output schemas (shape only; meaning is checked below) ----

export const citySuggestionOutputSchema = z.object({
  suggestions: z.array(z.object({ citySlug: z.string(), days: z.number().int(), reason: z.string() })),
  notes: z.array(z.string()),
});

export const itineraryOutputSchema = z.object({
  tripName: z.string(),
  days: z.array(
    z.object({
      dayNumber: z.number().int(),
      citySlug: z.string(),
      theme: z.string(),
      stops: z.array(z.object({ ref: z.string(), startTime: z.string().nullable(), note: z.string() })),
    }),
  ),
  notes: z.array(z.string()),
});

// ---- Shapes sent to the client ----

export interface CitySummary {
  slug: string;
  name: string;
  countryCode: string;
  countryName: string;
  latitude: number;
  longitude: number;
}

export interface Leg {
  from: string;
  to: string;
  /** Great-circle distance, not a road or transport distance. */
  straightLineKm: number;
}

export interface CitySuggestions {
  country: { code: string; name: string };
  totalDays: number;
  suggestions: { city: CitySummary & { population: number | null; isCapital: boolean }; days: number; reason: string }[];
  legs: Leg[];
  notes: string[];
  skipped: string[];
}

export interface DraftStop {
  ref: string;
  name: string;
  category: CandidateCategory;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  startTime: string | null;
  /** Triply AI's suggestion (not a fact). */
  aiNote: string;
  attribution: string;
}

export interface DraftDay {
  dayNumber: number;
  date: string;
  citySlug: string;
  theme: string;
  stops: DraftStop[];
  /** Straight line through the day's located stops in order (km), null with fewer than two. */
  straightLineKm: number | null;
  /** Set on the first day in a new city. */
  transfer: Leg | null;
}

export interface ItineraryDraft {
  name: string;
  startDate: string;
  endDate: string;
  cities: CitySummary[];
  legs: Leg[];
  days: DraftDay[];
  notes: string[];
}

export interface ItineraryPreview {
  proposalId: string;
  expiresAt: string;
  draft: ItineraryDraft;
  /** Parts of the AI's answer that were dropped, and why. */
  skipped: string[];
  /** Destinations whose place search was unavailable (only dishes could be suggested there). */
  placesUnavailable: string[];
  aiGenerated: true;
}

const store = new ProposalStore<ItineraryDraft, Trip>();
/** Tests only. */
export const itineraryProposals = store;

const summary = (city: CityInfo): CitySummary => ({
  slug: city.slug,
  name: city.name,
  countryCode: city.countryCode,
  countryName: city.countryName,
  latitude: city.latitude,
  longitude: city.longitude,
});

function legsOf(cities: CityInfo[]): Leg[] {
  return cities.slice(1).map((city, index) => ({
    from: cities[index]!.slug,
    to: city.slug,
    straightLineKm: round1(distanceKm(cities[index]!, city)),
  }));
}

const describeLegs = (legs: Leg[]) =>
  legs.length === 0 ? '' : `Straight-line distances (not travel distances):\n${legs.map((leg) => `${leg.from} → ${leg.to}: ${leg.straightLineKm} km`).join('\n')}`;

// ---- Country only: which cities ----

export async function suggestCities(body: CitySuggestionsBody): Promise<CitySuggestions> {
  const country = await loadCountry(body.countryCode);
  if (country.cities.length === 0) {
    throw new AppError('Triply has no destinations in this country yet', 404, 'DESTINATION_NOT_FOUND');
  }
  const totalDays = dayCountOf(body.startDate, body.endDate);
  const cityLines = country.cities.map((city) =>
    [
      city.slug,
      city.name,
      city.isCapital ? 'capital' : '',
      city.population === null ? '' : `population ${city.population}`,
      city.adminRegion ?? '',
      `${city.latitude.toFixed(3)},${city.longitude.toFixed(3)}`,
      cleanText(city.description ?? '', 160),
    ]
      .filter((part) => part !== '')
      .join(' | '),
  );
  const output = await aiProvider().generateStructured({
    system: CITY_SUGGESTION_SYSTEM,
    schema: citySuggestionOutputSchema,
    maxTokens: 8_000,
    messages: [
      {
        role: 'user',
        content: `Country: ${country.name} (${country.code})\nTrip length: ${totalDays} days\n${describePreferences(body.preferences)}\n\nDestinations (slug | name | facts | coordinates | description):\n${cityLines.join('\n')}`,
      },
    ],
  });

  const bySlug = new Map(country.cities.map((city) => [city.slug, city]));
  const skipped: string[] = [];
  const chosen: { city: CityInfo; days: number; reason: string }[] = [];
  let daysLeft = totalDays;
  for (const suggestion of output.suggestions) {
    const city = bySlug.get(suggestion.citySlug);
    if (city === undefined) {
      skipped.push('A suggested city is not in Triply’s catalog for this country.');
      continue;
    }
    if (chosen.some((item) => item.city.slug === city.slug)) continue;
    if (daysLeft < 1) {
      skipped.push(`${city.name}: no days left in the trip.`);
      continue;
    }
    const days = Math.min(Math.max(1, suggestion.days), daysLeft);
    daysLeft -= days;
    chosen.push({ city, days, reason: cleanText(suggestion.reason, 240) });
  }
  if (chosen.length === 0) throw invalidOutput();
  const cities = chosen.map((item) => item.city);
  return {
    country: { code: country.code, name: country.name },
    totalDays,
    suggestions: chosen.map(({ city, days, reason }) => ({
      city: { ...summary(city), population: city.population, isCapital: city.isCapital },
      days,
      reason,
    })),
    legs: legsOf(cities),
    notes: output.notes.slice(0, 5).map((note) => cleanText(note, 300)).filter((note) => note !== ''),
    skipped,
  };
}

// ---- One or more cities: the day-by-day draft ----

/** Turns the model's answer into a draft that only contains valid, real stops. */
export function resolveDraft(
  output: z.output<typeof itineraryOutputSchema>,
  input: { cities: CityInfo[]; candidates: Map<string, Candidate>; startDate: string; endDate: string; name?: string },
): { draft: ItineraryDraft; skipped: string[] } {
  const { cities, candidates, startDate, endDate } = input;
  // Model text never shows the data's internal codes (P…/F…): they become the names.
  const names = refNames(candidates);
  const text = (value: string, max: number) => cleanText(withoutRefs(value, names), max);
  const dayCount = dayCountOf(startDate, endDate);
  const cityBySlug = new Map(cities.map((city) => [city.slug, city]));
  const skipped: string[] = [];
  const answered = new Map<number, (typeof output.days)[number]>();
  for (const day of output.days) {
    if (day.dayNumber < 1 || day.dayNumber > dayCount) {
      skipped.push(`Day ${day.dayNumber} is outside the trip.`);
    } else if (answered.has(day.dayNumber)) {
      skipped.push(`Day ${day.dayNumber} was planned twice; the first plan was kept.`);
    } else if (!cityBySlug.has(day.citySlug)) {
      skipped.push(`Day ${day.dayNumber} was planned in a city that is not part of this trip.`);
    } else {
      answered.set(day.dayNumber, day);
    }
  }

  const used = new Set<string>();
  const days: DraftDay[] = [];
  let previousCity = cities[0]!.slug;
  for (let dayNumber = 1; dayNumber <= dayCount; dayNumber++) {
    const answer = answered.get(dayNumber);
    const citySlug = answer?.citySlug ?? previousCity;
    const stops: DraftStop[] = [];
    for (const stop of answer?.stops ?? []) {
      const candidate = candidates.get(stop.ref);
      if (candidate === undefined) {
        skipped.push(`Day ${dayNumber}: a suggested stop is not among the verified places and was left out.`);
        continue;
      }
      if (candidate.citySlug !== citySlug) {
        skipped.push(`Day ${dayNumber}: ${candidate.name} is not in ${cityBySlug.get(citySlug)!.name}.`);
        continue;
      }
      if (used.has(candidate.ref)) {
        skipped.push(`Day ${dayNumber}: ${candidate.name} was already planned on another day.`);
        continue;
      }
      if (stops.length >= AI_MAX_STOPS_PER_DAY) {
        skipped.push(`Day ${dayNumber}: more than ${AI_MAX_STOPS_PER_DAY} stops; ${candidate.name} was left out.`);
        continue;
      }
      used.add(candidate.ref);
      stops.push({
        ref: candidate.ref,
        name: stopNameOf(candidate),
        category: candidate.category,
        description: candidate.description,
        address: candidate.address,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        startTime: cleanTime(stop.startTime),
        aiNote: text(stop.note, 400),
        attribution: candidate.attribution,
      });
    }
    const from = cityBySlug.get(previousCity)!;
    const to = cityBySlug.get(citySlug)!;
    days.push({
      dayNumber,
      date: dateOfDay(startDate, dayNumber),
      citySlug,
      theme: text(answer?.theme ?? '', 80),
      stops,
      straightLineKm: straightLineKm(stops),
      transfer:
        dayNumber > 1 && citySlug !== previousCity
          ? { from: from.slug, to: to.slug, straightLineKm: round1(distanceKm(from, to)) }
          : null,
    });
    previousCity = citySlug;
  }

  if (days.every((day) => day.stops.length === 0)) throw invalidOutput();

  // The visiting order is the order of the days; requested cities without a day come last.
  const order: CityInfo[] = [];
  for (const day of days) {
    const city = cityBySlug.get(day.citySlug)!;
    if (!order.includes(city)) order.push(city);
  }
  for (const city of cities) {
    if (!order.includes(city)) {
      order.push(city);
      skipped.push(`${city.name} did not get a day; it stays in the trip without stops.`);
    }
  }

  const fallbackName = cities.length === 1 ? `${cities[0]!.name} trip` : `${cities.map((city) => city.name).join(', ')}`;
  const name =
    (input.name !== undefined ? cleanText(input.name, MAX_TRIP_NAME_LENGTH) : text(output.tripName, MAX_TRIP_NAME_LENGTH)) ||
    cleanText(fallbackName, MAX_TRIP_NAME_LENGTH);
  return {
    draft: {
      name,
      startDate,
      endDate,
      cities: order.map(summary),
      legs: legsOf(order),
      days,
      notes: output.notes.slice(0, 5).map((note) => text(note, 300)).filter((note) => note !== ''),
    },
    skipped,
  };
}

/**
 * Asks the model for a day-by-day plan of these cities and dates and resolves it against the
 * candidates (resolveDraft). Shared by new trips (generateItinerary) and saved trips
 * (planTripItinerary in tripAssistant.service). `instructions` are extra lines for the request.
 */
export async function draftItinerary(input: {
  cities: CityInfo[];
  candidates: CandidateSet;
  startDate: string;
  endDate: string;
  name?: string;
  preferences?: Preferences;
  instructions?: string[];
}): Promise<{ draft: ItineraryDraft; skipped: string[] }> {
  const { cities, candidates, startDate, endDate } = input;
  if (candidates.list.length === 0) {
    throw new AppError(
      'No verified places are available for these destinations right now. Please try again later.',
      503,
      'AI_UNAVAILABLE',
    );
  }
  const dayCount = dayCountOf(startDate, endDate);
  const output = await aiProvider().generateStructured({
    system: ITINERARY_SYSTEM,
    schema: itineraryOutputSchema,
    messages: [
      {
        role: 'user',
        content: [
          `Trip: ${dayCount} day${dayCount === 1 ? '' : 's'}, ${startDate} to ${endDate}.`,
          `Destinations in the traveller's order: ${cities.map((city) => `${city.name} (${city.slug})`).join(', ')}`,
          input.name ? `Trip name chosen by the traveller: ${input.name}` : '',
          ...(input.instructions ?? []),
          describePreferences(input.preferences),
          describeLegs(legsOf(cities)),
          `Candidates (ref | category | name | coordinates | address | description):\n\n${describeCandidates(cities, candidates)}`,
        ]
          .filter((part) => part !== '')
          .join('\n\n'),
      },
    ],
  });
  return resolveDraft(output, {
    cities,
    candidates: candidates.byRef,
    startDate,
    endDate,
    ...(input.name === undefined ? {} : { name: input.name }),
  });
}

export async function generateItinerary(userId: string, body: GenerateItineraryBody): Promise<ItineraryPreview> {
  const cities = await loadCities(body.cities);
  const candidates = await loadCandidates(cities);
  const { draft, skipped } = await draftItinerary({
    cities,
    candidates,
    startDate: body.startDate,
    endDate: body.endDate,
    ...(body.name === undefined ? {} : { name: body.name }),
    ...(body.preferences === undefined ? {} : { preferences: body.preferences }),
  });
  const { proposalId, expiresAt } = store.put(userId, draft);
  return { proposalId, expiresAt, draft, skipped, placesUnavailable: candidates.placesUnavailable, aiGenerated: true };
}

/**
 * Saves a generated draft as a new trip owned by the user, in one transaction (all or nothing).
 * Repeating the call for the same proposal returns the same trip instead of creating another.
 */
export function applyItinerary(userId: string, proposalId: string, body: ApplyItineraryBody): Promise<Trip> {
  return store.apply(proposalId, userId, (draft) =>
    prisma.$transaction(async (tx) => {
      const omit = new Set(body.omitStops ?? []);
      const { tripId, linkIdBySlug } = await insertTripTx(tx, userId, {
        name: body.name ?? draft.name,
        startDate: draft.startDate,
        endDate: draft.endDate,
        coverImageUrl: null,
        cityIds: draft.cities.map((city) => city.slug),
      });
      // One batched insert for the whole plan (see insertStopsTx).
      const stops = draft.days.flatMap((day) =>
        day.stops
          .filter((stop) => !omit.has(stop.ref))
          .map((stop) => ({
            dayNumber: day.dayNumber,
            name: stop.name,
            note: stopNoteOf(
              {
                ref: stop.ref,
                citySlug: day.citySlug,
                name: stop.name,
                category: stop.category,
                description: stop.description,
                address: stop.address,
                latitude: stop.latitude,
                longitude: stop.longitude,
                attribution: stop.attribution,
              },
              stop.aiNote,
            ),
            startTime: stop.startTime,
            address: stop.address === null ? null : cleanText(stop.address, 300),
            latitude: stop.latitude,
            longitude: stop.longitude,
            destinationId: linkIdBySlug.get(day.citySlug) ?? null,
          })),
      );
      await insertStopsTx(tx, tripId, stops);
      return findTripFor(tx, userId, tripId);
    }),
  );
}

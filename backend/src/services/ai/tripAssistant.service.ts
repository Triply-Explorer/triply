/**
 * Triply AI inside a trip: the traveller chats, the model answers and proposes itinerary
 * operations, and nothing changes until the traveller applies the proposal.
 *
 * Safety:
 *  - The model never touches the database. It returns a list of typed operations that refer to
 *    the trip's stops (S… refs) and to real candidate places and dishes (P…/F… refs).
 *  - The operations are replayed here on a copy of the itinerary. Each one is checked (the stop
 *    exists, the day exists, the day is not full, the place is real and belongs to a city of the
 *    trip); a failing one is dropped and reported, never guessed.
 *  - Applying needs owner or editor rights at that moment, runs in one transaction with the trip
 *    row locked, and only if the trip has not changed since the proposal was made (409
 *    PROPOSAL_STALE otherwise). Proposals that remove stops also need confirmRemovals (409
 *    CONFIRMATION_REQUIRED), so the traveller's own stops are never removed without consent.
 */
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { aiProvider } from '../../integrations/anthropic/anthropic.client.js';
import type { TripDetail, TripStop } from '../../types/trip.js';
import { AppError } from '../../utils/AppError.js';
import { type ChatBody, MAX_AI_CITIES, MAX_AI_DAYS, type TripItineraryBody } from '../../validators/ai.validators.js';
import { MAX_STOP_ADDRESS_LENGTH } from '../../validators/itinerary.validators.js';
import {
  MAX_ITINERARY_DAYS,
  MAX_STOPS_PER_DAY,
  dateOfDay,
  dayCountOf,
  daysOf,
  insertStopsTx,
  plannableDays,
} from '../itinerary.service.js';
import { findTripFor } from '../trip.service.js';
import { type Db, requireTripRole, touchTrip } from '../tripAccess.js';
import { type Candidate, type CityInfo, describeCandidates, loadCandidates, loadCities } from './aiCatalog.js';
import { cleanText, cleanTime, refNames, stopNameOf, stopNoteOf, straightLineKm, withoutRefs } from './aiText.js';
import { type ItineraryDraft, draftItinerary } from './itineraryPlanner.service.js';
import { PROPOSAL_TTL_MS, ProposalStore } from './proposalStore.js';
import { ASSISTANT_SYSTEM, describePreferences } from './prompts.js';

/** Cities whose places are offered to the model (the first ones of the trip). */
export const ASSISTANT_CITY_LIMIT = 8;
export const MAX_ADDED_DAYS = 7;

// ---- Model output ----

const operationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('add_stop'),
    ref: z.string(),
    dayNumber: z.number().int(),
    toPosition: z.number().int().nullable(),
    startTime: z.string().nullable(),
    note: z.string(),
  }),
  z.object({ type: z.literal('remove_stop'), stop: z.string() }),
  z.object({
    type: z.literal('move_stop'),
    stop: z.string(),
    toDayNumber: z.number().int(),
    toPosition: z.number().int().nullable(),
  }),
  z.object({ type: z.literal('set_time'), stop: z.string(), startTime: z.string().nullable() }),
  z.object({ type: z.literal('reorder_day'), dayNumber: z.number().int(), stops: z.array(z.string()) }),
  z.object({ type: z.literal('add_days'), count: z.number().int() }),
]);

export const assistantOutputSchema = z.object({
  reply: z.string(),
  impractical: z.string().nullable(),
  operations: z.array(operationSchema),
});
type Operation = z.output<typeof operationSchema>;

// ---- Proposal shapes ----

interface PlanStop {
  /** Existing stop id, or null for a stop this proposal adds. */
  id: string | null;
  /** S… for an existing stop, the candidate ref for a new one. */
  ref: string;
  name: string;
  startTime: string | null;
  latitude: number | null;
  longitude: number | null;
  /** New stops only. */
  candidate?: Candidate;
  aiNote?: string;
  destinationId?: string | null;
}

export interface ProposedChange {
  kind: 'add' | 'remove' | 'move' | 'time' | 'reorder' | 'add_days';
  description: string;
  dayNumber: number | null;
}

export interface ResultDay {
  dayNumber: number;
  date: string;
  changed: boolean;
  stops: {
    id: string | null;
    name: string;
    startTime: string | null;
    latitude: number | null;
    longitude: number | null;
    isNew: boolean;
    moved: boolean;
  }[];
  straightLineKm: number | null;
}

export interface EditProposal {
  proposalId: string;
  expiresAt: string;
  changes: ProposedChange[];
  /** Existing stops the proposal removes: applying needs confirmRemovals. */
  removals: { id: string; name: string; dayNumber: number }[];
  requiresConfirmation: boolean;
  newEndDate: string | null;
  days: ResultDay[];
}

export interface ChatAnswer {
  reply: string;
  impractical: string | null;
  proposal: EditProposal | null;
  skipped: string[];
  readOnly: boolean;
  aiGenerated: true;
}

interface StoredEdit {
  tripId: string;
  version: string;
  removals: { id: string; name: string; dayNumber: number }[];
  /** Final order of every changed day (existing ids and new-stop refs). */
  days: { dayNumber: number; stops: PlanStop[] }[];
  /** Existing stops whose day or time changes. */
  updates: { id: string; dayNumber: number; startTime: string | null }[];
  newEndDate: string | null;
}

const store = new ProposalStore<StoredEdit, TripDetail>();
/** Tests only. */
export const editProposals = store;

// ---- Reading the trip ----

/** The trip's version: changes on every edit (touchTrip / UPDATE … updated_at = now()). */
async function versionOf(db: Db, tripId: string): Promise<string> {
  const rows = await db.$queryRaw<{ version: string }[]>`
    SELECT (extract(epoch FROM updated_at) * 1000000)::bigint::text AS version FROM trips WHERE id = ${tripId}::uuid`;
  return rows[0]!.version;
}

interface TripContext {
  trip: TripDetail;
  version: string;
  canEdit: boolean;
  stopRefs: Map<string, TripStop>;
}

async function readTrip(userId: string, tripId: string): Promise<TripContext> {
  return prisma.$transaction(
    async (tx) => {
      const role = await requireTripRole(tx, userId, tripId, 'VIEWER');
      const trip = await findTripFor(tx, userId, tripId);
      const days = await daysOf(tx, tripId, trip.startDate, trip.endDate);
      const version = await versionOf(tx, tripId);
      const stopRefs = new Map<string, TripStop>();
      let n = 0;
      for (const day of days) for (const stop of day.stops) stopRefs.set(`S${++n}`, stop);
      return { trip: { ...trip, days }, version, canEdit: role !== 'VIEWER', stopRefs };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

function describeTrip(context: TripContext, cities: CityInfo[]): string {
  const { trip, stopRefs } = context;
  const refOf = new Map([...stopRefs].map(([ref, stop]) => [stop.id, ref]));
  const cityOfLink = new Map(trip.destinations.map((d) => [d.id, d.name]));
  const days = trip.days.map((day) => {
    const lines = day.stops.map((stop) =>
      [
        refOf.get(stop.id)!,
        stop.startTime ?? '--:--',
        stop.name,
        stop.destinationId === null ? '' : (cityOfLink.get(stop.destinationId) ?? ''),
        stop.latitude === null ? 'no location' : `${stop.latitude.toFixed(4)},${stop.longitude!.toFixed(4)}`,
        stop.note === null ? '' : `note: ${cleanText(stop.note, 120)}`,
      ]
        .filter((part) => part !== '')
        .join(' | '),
    );
    return `Day ${day.dayNumber} (${day.date}): ${lines.length === 0 ? 'free day' : `\n  ${lines.join('\n  ')}`}`;
  });
  const extra = trip.destinations.length > cities.length ? ` (candidates only for the first ${cities.length})` : '';
  return [
    `Trip: ${trip.name}, ${trip.startDate} to ${trip.endDate} (${trip.days.length} days).`,
    `Access: ${context.canEdit ? 'can edit' : 'read-only (answer only, no operations)'}.`,
    `Cities in order: ${trip.destinations.length === 0 ? 'none yet' : trip.destinations.map((d) => `${d.name} (${d.cityId})`).join(', ')}${extra}`,
    `Limits: at most ${MAX_STOPS_PER_DAY} stops a day; add_days adds at most ${MAX_ADDED_DAYS} days.`,
    `Itinerary:\n${days.join('\n')}`,
  ].join('\n');
}

// ---- Replaying the operations ----

const near = (a: { latitude: number | null; longitude: number | null }, b: { latitude: number | null; longitude: number | null }) =>
  a.latitude !== null &&
  b.latitude !== null &&
  Math.abs(a.latitude - b.latitude) < 0.0005 &&
  Math.abs(a.longitude! - b.longitude!) < 0.0005;

function insertAt<T>(list: T[], item: T, position: number | null): void {
  const index = position === null ? list.length : Math.min(Math.max(position - 1, 0), list.length);
  list.splice(index, 0, item);
}

interface Simulation {
  changes: ProposedChange[];
  skipped: string[];
  removals: { id: string; name: string; dayNumber: number }[];
  plan: Map<number, PlanStop[]>;
  dayCount: number;
  changedDays: Set<number>;
}

/** Applies the operations to a copy of the itinerary; invalid ones are skipped with a reason. */
export function simulate(
  context: TripContext,
  operations: Operation[],
  candidates: Map<string, Candidate>,
  linkOfCity: Map<string, string>,
): Simulation {
  const { trip, stopRefs } = context;
  const refOf = new Map([...stopRefs].map(([ref, stop]) => [stop.id, ref]));
  // Notes never show the data's internal codes (P…/F…/S…): they become the names.
  const names = refNames(candidates, stopRefs);
  const plan = new Map<number, PlanStop[]>();
  for (const day of trip.days) {
    plan.set(
      day.dayNumber,
      day.stops.map((stop) => ({
        id: stop.id,
        ref: refOf.get(stop.id)!,
        name: stop.name,
        startTime: stop.startTime,
        latitude: stop.latitude,
        longitude: stop.longitude,
      })),
    );
  }
  let dayCount = trip.days.length;
  const changes: ProposedChange[] = [];
  const skipped: string[] = [];
  const removals: Simulation['removals'] = [];
  const changedDays = new Set<number>();

  const find = (ref: string): { day: number; index: number; stop: PlanStop } | null => {
    for (const [day, stops] of plan) {
      const index = stops.findIndex((stop) => stop.ref === ref);
      if (index >= 0) return { day, index, stop: stops[index]! };
    }
    return null;
  };
  const validDay = (day: number) => Number.isInteger(day) && day >= 1 && day <= dayCount;
  const hasRoom = (day: number) => plan.get(day)!.length < MAX_STOPS_PER_DAY;

  for (const op of operations) {
    switch (op.type) {
      case 'add_stop': {
        const candidate = candidates.get(op.ref);
        if (candidate === undefined) {
          skipped.push('A suggested place is not among the verified places for this trip and was left out.');
          break;
        }
        if (!validDay(op.dayNumber)) {
          skipped.push(`${candidate.name}: day ${op.dayNumber} is not a day of this trip.`);
          break;
        }
        if (!hasRoom(op.dayNumber)) {
          skipped.push(`${candidate.name}: day ${op.dayNumber} already has ${MAX_STOPS_PER_DAY} stops.`);
          break;
        }
        const duplicate = [...plan.values()].flat().some(
          (stop) => stop.ref === candidate.ref || (stop.name === candidate.name && near(stop, candidate)),
        );
        if (duplicate) {
          skipped.push(`${candidate.name} is already in the itinerary.`);
          break;
        }
        insertAt(
          plan.get(op.dayNumber)!,
          {
            id: null,
            ref: candidate.ref,
            name: stopNameOf(candidate),
            startTime: cleanTime(op.startTime),
            latitude: candidate.latitude,
            longitude: candidate.longitude,
            candidate,
            aiNote: cleanText(withoutRefs(op.note, names), 400),
            destinationId: linkOfCity.get(candidate.citySlug) ?? null,
          },
          op.toPosition,
        );
        changedDays.add(op.dayNumber);
        changes.push({ kind: 'add', description: `Add ${candidate.name} to day ${op.dayNumber}`, dayNumber: op.dayNumber });
        break;
      }
      case 'remove_stop': {
        const found = find(op.stop);
        if (found === null) {
          skipped.push('A stop the AI wanted to remove is not in the itinerary.');
          break;
        }
        plan.get(found.day)!.splice(found.index, 1);
        changedDays.add(found.day);
        if (found.stop.id !== null) removals.push({ id: found.stop.id, name: found.stop.name, dayNumber: found.day });
        changes.push({ kind: 'remove', description: `Remove ${found.stop.name} from day ${found.day}`, dayNumber: found.day });
        break;
      }
      case 'move_stop': {
        const found = find(op.stop);
        if (found === null) {
          skipped.push('A stop the AI wanted to move is not in the itinerary.');
          break;
        }
        if (!validDay(op.toDayNumber)) {
          skipped.push(`${found.stop.name}: day ${op.toDayNumber} is not a day of this trip.`);
          break;
        }
        if (op.toDayNumber !== found.day && !hasRoom(op.toDayNumber)) {
          skipped.push(`${found.stop.name}: day ${op.toDayNumber} already has ${MAX_STOPS_PER_DAY} stops.`);
          break;
        }
        plan.get(found.day)!.splice(found.index, 1);
        insertAt(plan.get(op.toDayNumber)!, found.stop, op.toPosition);
        changedDays.add(found.day).add(op.toDayNumber);
        changes.push({
          kind: 'move',
          description:
            found.day === op.toDayNumber
              ? `Move ${found.stop.name} within day ${found.day}`
              : `Move ${found.stop.name} from day ${found.day} to day ${op.toDayNumber}`,
          dayNumber: op.toDayNumber,
        });
        break;
      }
      case 'set_time': {
        const found = find(op.stop);
        const time = op.startTime === null ? null : cleanTime(op.startTime);
        if (found === null || (op.startTime !== null && time === null)) {
          skipped.push('A time change could not be used (unknown stop or invalid time).');
          break;
        }
        found.stop.startTime = time;
        changedDays.add(found.day);
        changes.push({
          kind: 'time',
          description: time === null ? `Clear the time of ${found.stop.name}` : `Set ${found.stop.name} to ${time}`,
          dayNumber: found.day,
        });
        break;
      }
      case 'reorder_day': {
        const stops = validDay(op.dayNumber) ? plan.get(op.dayNumber)! : null;
        const refs = stops?.map((stop) => stop.ref) ?? [];
        const same =
          stops !== null &&
          op.stops.length === refs.length &&
          new Set(op.stops).size === refs.length &&
          op.stops.every((ref) => refs.includes(ref));
        if (!same) {
          skipped.push(`The new order for day ${op.dayNumber} did not list exactly that day's stops.`);
          break;
        }
        stops.sort((a, b) => op.stops.indexOf(a.ref) - op.stops.indexOf(b.ref));
        changedDays.add(op.dayNumber);
        changes.push({ kind: 'reorder', description: `Reorder day ${op.dayNumber}`, dayNumber: op.dayNumber });
        break;
      }
      case 'add_days': {
        const room = Math.min(MAX_ADDED_DAYS, MAX_ITINERARY_DAYS - dayCount);
        if (!Number.isInteger(op.count) || op.count < 1 || op.count > room) {
          skipped.push(`Adding ${op.count} days is not possible (at most ${MAX_ADDED_DAYS} at a time).`);
          break;
        }
        for (let i = 1; i <= op.count; i++) plan.set(dayCount + i, []);
        dayCount += op.count;
        changes.push({
          kind: 'add_days',
          description: `Add ${op.count} day${op.count === 1 ? '' : 's'} (the trip ends on ${dateOfDay(trip.startDate, dayCount)})`,
          dayNumber: null,
        });
        break;
      }
    }
  }
  return { changes, skipped, removals, plan, dayCount, changedDays };
}

function buildEdit(context: TripContext, simulation: Simulation): { stored: StoredEdit; days: ResultDay[] } {
  const original = new Map<string, { day: number; startTime: string | null }>();
  for (const day of context.trip.days) for (const stop of day.stops) original.set(stop.id, { day: day.dayNumber, startTime: stop.startTime });

  const updates: StoredEdit['updates'] = [];
  const days: ResultDay[] = [];
  for (const [dayNumber, stops] of [...simulation.plan].sort((a, b) => a[0] - b[0])) {
    for (const stop of stops) {
      if (stop.id === null) continue;
      const before = original.get(stop.id)!;
      if (before.day !== dayNumber || before.startTime !== stop.startTime) {
        updates.push({ id: stop.id, dayNumber, startTime: stop.startTime });
      }
    }
    days.push({
      dayNumber,
      date: dateOfDay(context.trip.startDate, dayNumber),
      changed: simulation.changedDays.has(dayNumber),
      stops: stops.map((stop) => ({
        id: stop.id,
        name: stop.name,
        startTime: stop.startTime,
        latitude: stop.latitude,
        longitude: stop.longitude,
        isNew: stop.id === null,
        moved: stop.id !== null && original.get(stop.id)!.day !== dayNumber,
      })),
      straightLineKm: straightLineKm(stops),
    });
  }
  const added = simulation.dayCount > context.trip.days.length;
  return {
    stored: {
      tripId: context.trip.id,
      version: context.version,
      removals: simulation.removals,
      days: [...simulation.changedDays].sort((a, b) => a - b).map((dayNumber) => ({ dayNumber, stops: simulation.plan.get(dayNumber)! })),
      updates,
      newEndDate: added ? dateOfDay(context.trip.startDate, simulation.dayCount) : null,
    },
    days,
  };
}

// ---- Chat ----

export async function chatAboutTrip(userId: string, tripId: string, body: ChatBody): Promise<ChatAnswer> {
  const context = await readTrip(userId, tripId);
  const cities = context.trip.destinations.length === 0
    ? []
    : await loadCities(context.trip.destinations.slice(0, ASSISTANT_CITY_LIMIT).map((d) => d.cityId));
  const candidates = await loadCandidates(cities);

  const data = [
    describeTrip(context, cities),
    describePreferences(body.preferences),
    cities.length === 0
      ? 'Candidates: none (the trip has no cities yet).'
      : `Candidates (ref | category | name | coordinates | address | description):\n\n${describeCandidates(cities, candidates)}`,
  ].join('\n\n');
  // The trip data goes before the conversation, as the first user turn's context.
  const [first, ...rest] = body.messages;
  const output = await aiProvider().generateStructured({
    system: ASSISTANT_SYSTEM,
    schema: assistantOutputSchema,
    messages: [{ role: 'user', content: `<trip_data>\n${data}\n</trip_data>\n\n${first!.content}` }, ...rest],
  });

  // The reply and its warning never show the data's internal codes (P…/F…/S…) either.
  const names = refNames(candidates.byRef, context.stopRefs);
  const answer: ChatAnswer = {
    reply: cleanText(withoutRefs(output.reply, names), 2_000) || 'Here is what I found.',
    impractical:
      output.impractical === null ? null : cleanText(withoutRefs(output.impractical, names), 600) || null,
    proposal: null,
    skipped: [],
    readOnly: !context.canEdit,
    aiGenerated: true,
  };
  if (!context.canEdit || output.operations.length === 0) return answer;

  const linkOfCity = new Map(context.trip.destinations.map((d) => [d.cityId, d.id]));
  const simulation = simulate(context, output.operations, candidates.byRef, linkOfCity);
  answer.skipped = simulation.skipped;
  if (simulation.changes.length === 0) return answer;

  const { stored, days } = buildEdit(context, simulation);
  const { proposalId, expiresAt } = store.put(userId, stored);
  answer.proposal = {
    proposalId,
    expiresAt,
    changes: simulation.changes,
    removals: stored.removals,
    requiresConfirmation: stored.removals.length > 0,
    newEndDate: stored.newEndDate,
    days,
  };
  return answer;
}

// ---- A complete itinerary for a saved trip ----

/** Extra lines for the planner when it plans a trip the traveller already saved. */
export const TRIP_ITINERARY_INSTRUCTIONS = [
  'This plan is for a trip the traveller already saved: keep its dates and its cities.',
  'Spread every day over the morning (08:00-12:00), the afternoon (12:00-17:00) and the evening (17:00-22:00): give every stop a startTime, in visiting order.',
  'When food places or dishes are listed for a city, include one on most days there.',
  'Fill each day to its pace: about 2-3 stops when relaxed, 3-5 when balanced (or no pace is given) and 5-7 when packed. Mix sights with food: a day of dishes only is not a plan when places are listed for its city.',
];

export interface TripItinerary {
  /** Applied with POST /trips/:tripId/ai/proposals/:proposalId/apply, like a chat proposal. */
  proposal: EditProposal;
  /** The plan with its details (themes, places, notes) for the preview. */
  draft: ItineraryDraft;
  skipped: string[];
  placesUnavailable: string[];
  /** True when an identical preview that is still open was returned instead of asking again. */
  reused: boolean;
  aiGenerated: true;
}

/**
 * Avoids asking the model twice for the same plan: identical requests (same user, trip version,
 * preferences and replace flag) share one running request, and get the open preview back while
 * it can still be applied. In memory, like the proposals themselves.
 */
const RECENT_LIMIT = 500;
const recentItineraries = new Map<string, { result: TripItinerary; userId: string; expiresAt: number }>();
const runningItineraries = new Map<string, Promise<TripItinerary>>();

/** Tests only. */
export function clearItineraryCache(): void {
  recentItineraries.clear();
  runningItineraries.clear();
}

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${sortedJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function recentItinerary(key: string, userId: string): TripItinerary | null {
  const now = Date.now();
  for (const [entryKey, entry] of recentItineraries) {
    if (entry.expiresAt <= now) recentItineraries.delete(entryKey);
  }
  const entry = recentItineraries.get(key);
  if (entry === undefined || !store.isPending(entry.result.proposal.proposalId, userId)) return null;
  return entry.result;
}

function rememberItinerary(key: string, userId: string, result: TripItinerary): void {
  while (recentItineraries.size >= RECENT_LIMIT) {
    const oldest = recentItineraries.keys().next().value;
    if (oldest === undefined) break;
    recentItineraries.delete(oldest);
  }
  recentItineraries.set(key, { result, userId, expiresAt: Date.now() + PROPOSAL_TTL_MS });
}

/** The preview that was regenerated: never answered again, and no longer applicable. */
function forgetItinerary(userId: string, proposalId: string): void {
  for (const [key, entry] of recentItineraries) {
    if (entry.userId === userId && entry.result.proposal.proposalId === proposalId) recentItineraries.delete(key);
  }
  store.discard(proposalId, userId);
}

/**
 * A complete day-by-day itinerary for a saved trip (owner or editor), from its cities and dates,
 * as a proposal: nothing is saved until the traveller applies it. Places are verified the same
 * way as for a new trip (draftItinerary). An empty trip gets stops; a trip with stops needs
 * `replace`, and its stops are listed as removals that applying must confirm.
 */
export async function planTripItinerary(userId: string, tripId: string, body: TripItineraryBody): Promise<TripItinerary> {
  // The preview being regenerated stays applicable until a new one exists: if this request
  // fails, the traveller can still save the plan they see, or try again.
  const previous = body.previousProposalId;
  const result = await newItinerary(userId, tripId, body);
  if (previous !== undefined && previous !== result.proposal.proposalId) forgetItinerary(userId, previous);
  return result;
}

async function newItinerary(userId: string, tripId: string, body: TripItineraryBody): Promise<TripItinerary> {
  const context = await readTrip(userId, tripId);
  const { trip } = context;
  if (!context.canEdit) {
    throw new AppError('Only the trip owner and editors can plan this trip with Triply AI.', 403, 'FORBIDDEN');
  }
  if (trip.destinations.length === 0) {
    throw new AppError('Add a city to this trip before asking Triply AI for an itinerary.', 422, 'TRIP_HAS_NO_CITIES');
  }
  if (dayCountOf(trip.startDate, trip.endDate) > MAX_AI_DAYS) {
    throw new AppError(`Triply AI plans trips of up to ${MAX_AI_DAYS} days.`, 422, 'TRIP_TOO_LONG');
  }
  const planned = trip.days.reduce((sum, day) => sum + day.stops.length, 0);
  if (planned > 0 && body.replace !== true) {
    throw new AppError(
      'This trip already has an itinerary. Regenerate it to replace the planned stops.',
      409,
      'ITINERARY_EXISTS',
    );
  }

  const replace = planned > 0;
  const key = `${userId}|${tripId}|${context.version}|${replace}|${sortedJson(body.preferences ?? {})}`;
  const recent = recentItinerary(key, userId);
  // Regenerating never answers with the preview being replaced.
  if (recent !== null && recent.proposal.proposalId !== body.previousProposalId) return { ...recent, reused: true };
  const running = runningItineraries.get(key);
  if (running !== undefined) return running;

  const request = itineraryFor(userId, context, replace, body).finally(() => runningItineraries.delete(key));
  runningItineraries.set(key, request);
  const result = await request;
  rememberItinerary(key, userId, result);
  return result;
}

async function itineraryFor(
  userId: string,
  context: TripContext,
  replace: boolean,
  body: TripItineraryBody,
): Promise<TripItinerary> {
  const { trip } = context;
  const destinations = trip.destinations.slice(0, MAX_AI_CITIES);
  const cities = await loadCities(destinations.map((destination) => destination.cityId));
  const candidates = await loadCandidates(cities);
  const { draft, skipped } = await draftItinerary({
    cities,
    candidates,
    startDate: trip.startDate,
    endDate: trip.endDate,
    name: trip.name,
    instructions: TRIP_ITINERARY_INSTRUCTIONS,
    ...(body.preferences === undefined ? {} : { preferences: body.preferences }),
  });
  if (trip.destinations.length > destinations.length) {
    skipped.push(`Triply AI planned the first ${destinations.length} cities of this trip; the others get no stops in this plan.`);
  }

  const linkOfCity = new Map(trip.destinations.map((destination) => [destination.cityId, destination.id]));
  const cityName = new Map(cities.map((city) => [city.slug, city.name]));
  const draftDay = new Map(draft.days.map((day) => [day.dayNumber, day]));
  const removals = replace
    ? trip.days.flatMap((day) => day.stops.map((stop) => ({ id: stop.id, name: stop.name, dayNumber: day.dayNumber })))
    : [];
  const plan = new Map<number, PlanStop[]>();
  const changes: ProposedChange[] = [];
  for (const day of trip.days) {
    const planned = draftDay.get(day.dayNumber);
    const stops: PlanStop[] = (planned?.stops ?? []).map((stop) => ({
      id: null,
      ref: stop.ref,
      name: stop.name,
      startTime: stop.startTime,
      latitude: stop.latitude,
      longitude: stop.longitude,
      candidate: candidates.byRef.get(stop.ref)!,
      aiNote: stop.aiNote,
      destinationId: linkOfCity.get(planned!.citySlug) ?? null,
    }));
    plan.set(day.dayNumber, stops);
    if (planned !== undefined && stops.length > 0) {
      changes.push({
        kind: 'add',
        description: `Day ${day.dayNumber} in ${cityName.get(planned.citySlug) ?? 'the trip'}: ${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}`,
        dayNumber: day.dayNumber,
      });
    }
  }
  if (removals.length > 0) {
    changes.unshift({
      kind: 'remove',
      description: `Replace the ${removals.length} ${removals.length === 1 ? 'stop' : 'stops'} already planned`,
      dayNumber: null,
    });
  }

  const simulation: Simulation = {
    changes,
    skipped,
    removals,
    plan,
    dayCount: trip.days.length,
    changedDays: new Set(trip.days.map((day) => day.dayNumber)),
  };
  const { stored, days } = buildEdit(context, simulation);
  const { proposalId, expiresAt } = store.put(userId, stored);
  return {
    proposal: {
      proposalId,
      expiresAt,
      changes,
      removals: stored.removals,
      requiresConfirmation: stored.removals.length > 0,
      newEndDate: null,
      days,
    },
    draft,
    skipped,
    placesUnavailable: candidates.placesUnavailable,
    reused: false,
    aiGenerated: true,
  };
}

// ---- Applying ----

const stale = () =>
  new AppError('The trip changed since Triply AI made this suggestion. Ask again to get an updated one.', 409, 'PROPOSAL_STALE');

async function applyEdit(userId: string, edit: StoredEdit, confirmRemovals: boolean): Promise<TripDetail> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, edit.tripId, 'EDITOR', true);
    if ((await versionOf(tx, edit.tripId)) !== edit.version) throw stale();
    if (edit.removals.length > 0 && !confirmRemovals) {
      throw new AppError(
        `This suggestion removes ${edit.removals.length} stop${edit.removals.length === 1 ? '' : 's'}: confirm the removal to apply it.`,
        409,
        'CONFIRMATION_REQUIRED',
      );
    }
    const tripId = edit.tripId;
    if (edit.newEndDate !== null) {
      await tx.$executeRaw`UPDATE trips SET end_date = ${edit.newEndDate}::date WHERE id = ${tripId}::uuid`;
    }
    // A fixed number of statements however big the edit (a whole itinerary on a distant
    // database must fit in the transaction time limit): one delete, one insert, one count check
    // and one position update for all days.
    if (edit.removals.length > 0) {
      const removalIds = edit.removals.map((removal) => removal.id);
      const deleted = await tx.$executeRaw`
        DELETE FROM trip_stops WHERE id = ANY(${removalIds}::uuid[]) AND trip_id = ${tripId}::uuid`;
      if (deleted !== removalIds.length) throw stale();
    }
    for (const update of edit.updates) {
      const updated = await tx.$executeRaw`
        UPDATE trip_stops SET day_number = ${update.dayNumber}::int, start_time = ${update.startTime}, updated_at = now()
        WHERE id = ${update.id}::uuid AND trip_id = ${tripId}::uuid`;
      if (updated !== 1) throw stale();
    }
    const newStops = edit.days.flatMap((day) =>
      day.stops
        .filter((stop) => stop.id === null)
        .map((stop) => {
          const candidate = stop.candidate!;
          return {
            dayNumber: day.dayNumber,
            name: stop.name,
            note: stopNoteOf(candidate, stop.aiNote ?? ''),
            startTime: stop.startTime,
            address: candidate.address === null ? null : cleanText(candidate.address, MAX_STOP_ADDRESS_LENGTH),
            latitude: candidate.latitude,
            longitude: candidate.longitude,
            destinationId: stop.destinationId ?? null,
          };
        }),
    );
    const newIds = (await insertStopsTx(tx, tripId, newStops)).values();
    const order = edit.days.map((day) => ({
      dayNumber: day.dayNumber,
      ids: day.stops.map((stop) => stop.id ?? newIds.next().value!),
    }));
    if (order.length > 0) {
      // Every changed day must now hold exactly its planned stops; then they get their positions.
      const counts = await tx.$queryRaw<{ day: number; n: number }[]>`
        SELECT day_number AS day, count(*)::int AS n FROM trip_stops
        WHERE trip_id = ${tripId}::uuid AND day_number = ANY(${order.map((day) => day.dayNumber)}::int[])
        GROUP BY day_number`;
      const countOf = new Map(counts.map((row) => [row.day, row.n]));
      if (order.some((day) => (countOf.get(day.dayNumber) ?? 0) !== day.ids.length)) throw stale();
      const ids = order.flatMap((day) => day.ids);
      if (ids.length > 0) {
        const positions = order.flatMap((day) => day.ids.map((_, index) => index));
        await tx.$executeRaw`
          UPDATE trip_stops AS s SET position = o.position
          FROM unnest(${ids}::uuid[], ${positions}::int[]) AS o(id, position)
          WHERE s.id = o.id AND s.trip_id = ${tripId}::uuid`;
      }
    }
    await touchTrip(tx, tripId);
    const trip = await findTripFor(tx, userId, tripId);
    const days = await daysOf(tx, tripId, trip.startDate, trip.endDate);
    if (days.length !== plannableDays(trip.startDate, trip.endDate)) throw stale();
    return { ...trip, days };
  });
}

/** Applies a chat proposal (owner or editor). Repeats of a successful apply return the same trip. */
export async function applyTripProposal(
  userId: string,
  tripId: string,
  proposalId: string,
  confirmRemovals: boolean,
): Promise<TripDetail> {
  try {
    return await store.apply(proposalId, userId, (edit) => {
      if (edit.tripId !== tripId) {
        throw new AppError('This suggestion has expired. Ask Triply AI again.', 410, 'PROPOSAL_EXPIRED');
      }
      return applyEdit(userId, edit, confirmRemovals);
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'PROPOSAL_STALE') store.discard(proposalId);
    throw error;
  }
}

/**
 * Real-provider smoke test for Triply AI (verification gates 1–5). It makes real model calls
 * (Anthropic, billed, or Gemini, as aiProvider() picks) and Geoapify place searches, so run it
 * on purpose only:
 *
 *   npm run ai:smoke                         # gates 1–4
 *   npm run ai:smoke -- --country=TR --single=istanbul --multi=istanbul,izmir
 *
 * Gate 5 (chat) runs only when TRIPLY_SMOKE_USER_ID and TRIPLY_SMOKE_TRIP_ID name a disposable
 * test account and trip (never a real user's); chat never writes, it only returns a proposal.
 *
 * Safety: the API key is read by the backend config only and never printed; nothing here writes
 * trips or users (previews live in memory and are discarded when the script ends). Output is a
 * summary: counts, place names from the catalog / OpenStreetMap, and dropped items.
 */
import { env } from '../src/config/env.js';
import { disconnectDatabase } from '../src/config/database.js';
import { aiProvider } from '../src/integrations/anthropic/anthropic.client.js';
import { generateItinerary, suggestCities } from '../src/services/ai/itineraryPlanner.service.js';
import { chatAboutTrip } from '../src/services/ai/tripAssistant.service.js';
import { AppError } from '../src/utils/AppError.js';
import { z } from 'zod';

const SMOKE_USER = '00000000-0000-4000-8000-00000000a1a1';

function argument(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found === undefined ? fallback : found.slice(prefix.length);
}

/** Dates a few weeks ahead, `days` long. */
function tripDates(days: number): { startDate: string; endDate: string } {
  const start = new Date(Date.now() + 30 * 86_400_000);
  const end = new Date(start.getTime() + (days - 1) * 86_400_000);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

function describeFailure(error: unknown): string {
  if (error instanceof AppError) return `${error.statusCode} ${error.code}: ${error.message}`;
  return error instanceof Error ? error.name : 'unknown error';
}

type Gate = { name: string; run: () => Promise<string> };

const gates: Gate[] = [
  {
    name: '1. Provider smoke test (structured output)',
    run: async () => {
      const answer = await aiProvider().generateStructured({
        system: 'Answer with the JSON the schema asks for.',
        messages: [{ role: 'user', content: 'Reply with ok = true.' }],
        schema: z.object({ ok: z.boolean() }),
        maxTokens: 2048,
      });
      return `${providerLabel()}: ok = ${String(answer.ok)}`;
    },
  },
  {
    name: '2. Country-only generation (city suggestions)',
    run: async () => {
      const result = await suggestCities({
        countryCode: argument('country', 'TR'),
        ...tripDates(5),
        preferences: { pace: 'balanced', interests: ['history', 'food'] },
      });
      const cities = result.suggestions.map((item) => `${item.city.name} (${item.days} d)`).join(', ');
      return `${result.country.name}: ${cities}; skipped ${result.skipped.length}`;
    },
  },
  {
    name: '3. Single-city itinerary',
    run: async () => {
      const preview = await generateItinerary(SMOKE_USER, {
        cities: [argument('single', 'istanbul')],
        ...tripDates(2),
        preferences: { pace: 'relaxed', interests: ['culture'] },
      });
      return summarizePreview(preview);
    },
  },
  {
    name: '4. Multi-city itinerary',
    run: async () => {
      const preview = await generateItinerary(SMOKE_USER, {
        cities: argument('multi', 'istanbul,izmir').split(','),
        ...tripDates(4),
        preferences: { pace: 'balanced', interests: ['history', 'nature'] },
      });
      return summarizePreview(preview);
    },
  },
  {
    name: '5. Chat modification (disposable test trip only)',
    run: async () => {
      const userId = process.env['TRIPLY_SMOKE_USER_ID'];
      const tripId = process.env['TRIPLY_SMOKE_TRIP_ID'];
      if (!userId || !tripId) return 'SKIPPED: TRIPLY_SMOKE_USER_ID / TRIPLY_SMOKE_TRIP_ID not set';
      const answer = await chatAboutTrip(userId, tripId, {
        messages: [{ role: 'user', content: 'Add one museum to day 1 and make day 1 more relaxed.' }],
      });
      const changes = answer.proposal?.changes.map((change) => change.kind).join(', ') ?? 'none';
      return `reply ${answer.reply.length} chars; proposed changes: ${changes}; read-only ${String(answer.readOnly)}`;
    },
  },
];

/** Which provider and model aiProvider() uses (the same rule; never the key). */
function providerLabel(): string {
  const choice = env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : 'gemini');
  return choice === 'gemini'
    ? `Gemini, model ${env.GEMINI_MODEL}`
    : `Anthropic, model ${env.ANTHROPIC_MODEL}, effort ${env.ANTHROPIC_EFFORT}`;
}

function summarizePreview(preview: Awaited<ReturnType<typeof generateItinerary>>): string {
  const days = preview.draft.days
    .map((day) => `day ${day.dayNumber} ${day.citySlug}: ${day.stops.map((stop) => stop.name).join(' → ')}`)
    .join('\n      ');
  const located = preview.draft.days.flatMap((day) => day.stops).filter((stop) => stop.latitude !== null).length;
  return (
    `"${preview.draft.name}", ${preview.draft.days.length} days, ${located} located stops, ` +
    `skipped ${preview.skipped.length}, places unavailable: ${preview.placesUnavailable.join(', ') || 'none'}\n      ${days}`
  );
}

async function main(): Promise<void> {
  if (!env.ANTHROPIC_API_KEY && !env.GEMINI_API_KEY) {
    console.log('Neither ANTHROPIC_API_KEY nor GEMINI_API_KEY is set: nothing was called. Set one in backend/.env (never commit it).');
    process.exitCode = 1;
    return;
  }
  console.log(`Provider: ${providerLabel()}`);
  let failed = 0;
  for (const gate of gates) {
    const started = performance.now();
    try {
      const summary = await gate.run();
      console.log(`PASS ${gate.name} (${Math.round(performance.now() - started)} ms)\n      ${summary}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${gate.name}: ${describeFailure(error)}`);
    }
  }
  process.exitCode = failed === 0 ? 0 : 1;
}

try {
  await main();
} finally {
  await disconnectDatabase();
}

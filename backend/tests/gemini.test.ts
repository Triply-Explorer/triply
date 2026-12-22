/**
 * Offline tests for the Gemini provider: the request it sends, the JSON Schema it derives from
 * the Zod schema, how it reads answers, how it maps SDK errors, and which provider aiProvider()
 * picks. The Gemini SDK client is faked; no network call is made.
 */
import { ApiError, FinishReason } from '@google/genai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const sdk = vi.hoisted(() => ({
  constructed: [] as unknown[],
  requests: [] as unknown[],
  respond: (): unknown => ({ candidates: [] }),
}));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  class FakeGoogleGenAI {
    models = {
      generateContent: async (request: unknown) => {
        sdk.requests.push(request);
        return sdk.respond();
      },
    };
    constructor(options: unknown) {
      sdk.constructed.push(options);
    }
  }
  return { ...actual, GoogleGenAI: FakeGoogleGenAI };
});

const { env } = await import('../src/config/env.js');
const { aiProvider, setAiProviderForTests } = await import('../src/integrations/anthropic/anthropic.client.js');
const { describeGeminiError, readGeminiResponse, toGeminiSchema } = await import(
  '../src/integrations/gemini/gemini.client.js'
);

// The same features as the real output schemas: a discriminated union, nullable fields, integers.
const schema = z.object({
  reply: z.string(),
  impractical: z.string().nullable(),
  operations: z.array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('move_stop'), stop: z.string(), toPosition: z.number().int().nullable() }),
      z.object({ type: z.literal('remove_stop'), stop: z.string() }),
    ]),
  ),
});

const answer = { reply: 'Done', impractical: null, operations: [{ type: 'remove_stop', stop: 's1' }] };
const finished = (text: string, finishReason: FinishReason = FinishReason.STOP) => ({
  candidates: [{ finishReason, content: { role: 'model', parts: [{ text }] } }],
});

afterEach(() => {
  env.GEMINI_API_KEY = undefined;
  env.ANTHROPIC_API_KEY = undefined;
  env.AI_PROVIDER = undefined;
  sdk.requests.length = 0;
  vi.restoreAllMocks();
});

describe('Gemini JSON Schema', () => {
  it('keeps the shape and drops what Gemini does not support', () => {
    const json = JSON.stringify(toGeminiSchema(schema));
    expect(json).not.toContain('"const"');
    expect(json).not.toContain('$schema');
    expect(json).not.toContain(String(Number.MAX_SAFE_INTEGER));
    expect(json).toContain('"enum":["move_stop"]');
    expect(json).toContain('"type":"null"');
    expect(json).toContain('"required":["reply","impractical","operations"]');
  });
});

describe('Gemini answers', () => {
  it('parses a finished answer and ignores thought parts', () => {
    const response = {
      candidates: [
        {
          finishReason: FinishReason.STOP,
          content: { parts: [{ text: 'thinking…', thought: true }, { text: JSON.stringify(answer) }] },
        },
      ],
    };
    expect(readGeminiResponse(schema, response)).toEqual(answer);
  });

  it('maps blocks, truncation and invalid JSON to safe errors', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = (response: unknown) => () => readGeminiResponse(schema, response as never);
    expect(run(finished('{}', FinishReason.SAFETY))).toThrow(expect.objectContaining({ code: 'AI_REFUSED', statusCode: 422 }));
    expect(run(finished('{}', FinishReason.PROHIBITED_CONTENT))).toThrow(expect.objectContaining({ code: 'AI_REFUSED' }));
    expect(run({ promptFeedback: { blockReason: 'SAFETY' }, candidates: [] })).toThrow(
      expect.objectContaining({ code: 'AI_REFUSED' }),
    );
    expect(run(finished('{"reply":', FinishReason.MAX_TOKENS))).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT', statusCode: 502 }));
    expect(run({ candidates: [] })).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
    expect(run(finished('not json'))).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
    expect(run(finished('{"reply": 3}'))).toThrow(expect.objectContaining({ code: 'AI_INVALID_OUTPUT' }));
  });
});

describe('Gemini errors', () => {
  it('maps SDK errors without leaking details', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = (status: number) => new ApiError({ message: `secret detail ${status}`, status });
    expect(describeGeminiError(api(429))).toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });
    expect(describeGeminiError(api(429)).message).toContain('try again in a minute');
    expect(describeGeminiError(api(401))).toMatchObject({ statusCode: 503, code: 'SERVICE_NOT_CONFIGURED' });
    expect(describeGeminiError(api(403))).toMatchObject({ statusCode: 503, code: 'SERVICE_NOT_CONFIGURED' });
    expect(describeGeminiError(api(400))).toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });
    expect(describeGeminiError(api(503))).toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });
    expect(describeGeminiError(api(500)).message).not.toContain('secret');
    expect(describeGeminiError(new Error('socket hang up')).message).not.toContain('socket');
  });
});

describe('provider choice', () => {
  it('uses Gemini when only GEMINI_API_KEY is set, and sends the request in Gemini form', async () => {
    env.GEMINI_API_KEY = 'AQ.test-only-gemini-key';
    sdk.respond = () => finished(JSON.stringify(answer));
    const result = await aiProvider().generateStructured({
      system: 'Be brief.',
      messages: [
        { role: 'user', content: 'Plan it' },
        { role: 'assistant', content: 'Here it is' },
        { role: 'user', content: 'Remove s1' },
      ],
      schema,
      maxTokens: 1234,
    });
    expect(result).toEqual(answer);
    expect(sdk.constructed.at(-1)).toMatchObject({ apiKey: 'AQ.test-only-gemini-key' });
    const sent = sdk.requests.at(-1) as Record<string, unknown> & { config: Record<string, unknown> };
    expect(sent.model).toBe(env.GEMINI_MODEL);
    expect(sent.contents).toEqual([
      { role: 'user', parts: [{ text: 'Plan it' }] },
      { role: 'model', parts: [{ text: 'Here it is' }] },
      { role: 'user', parts: [{ text: 'Remove s1' }] },
    ]);
    expect(sent.config).toMatchObject({
      systemInstruction: 'Be brief.',
      maxOutputTokens: 1234,
      responseMimeType: 'application/json',
      responseJsonSchema: toGeminiSchema(schema),
    });
  });

  it('answers SERVICE_NOT_CONFIGURED without any key, and respects AI_PROVIDER', () => {
    expect(() => aiProvider()).toThrow(expect.objectContaining({ code: 'SERVICE_NOT_CONFIGURED', statusCode: 503 }));
    env.ANTHROPIC_API_KEY = 'sk-test-only-anthropic-key';
    env.AI_PROVIDER = 'gemini';
    expect(() => aiProvider()).toThrow(expect.objectContaining({ code: 'SERVICE_NOT_CONFIGURED' }));
  });

  it('a test override still wins', () => {
    const fake = { generateStructured: vi.fn() };
    setAiProviderForTests(fake as never);
    expect(aiProvider()).toBe(fake);
    setAiProviderForTests(null);
  });
});

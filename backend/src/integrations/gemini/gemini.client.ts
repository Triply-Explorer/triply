/**
 * Triply AI through Google Gemini: the official @google/genai SDK, called from the backend only.
 * The key comes from GEMINI_API_KEY and nowhere else.
 *
 * It implements the same AiProvider as the Anthropic client: one call that asks for a JSON
 * answer following a Zod schema (sent to Gemini as a JSON Schema), parsed and checked against
 * that same schema here. The services check it again against the real data before anything is
 * shown or saved, exactly as with Anthropic.
 */
import { ApiError, FinishReason, GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { type AiProvider, type StructuredRequest, invalidOutput, parseStructured } from '../anthropic/anthropic.client.js';

const DEFAULT_MAX_TOKENS = 16_000;

const unavailable = () =>
  new AppError('Triply AI is unavailable right now. Please try again in a moment.', 503, 'AI_UNAVAILABLE');
const refused = () =>
  new AppError('Triply AI cannot help with this request. Try rephrasing it as a travel question.', 422, 'AI_REFUSED');

/** Finish reasons that mean Gemini blocked the answer for policy reasons. */
const BLOCKED: ReadonlySet<string> = new Set([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
  FinishReason.IMAGE_SAFETY,
]);

/**
 * The Zod schema as a JSON Schema Gemini accepts. Gemini supports a subset of JSON Schema:
 * `const` becomes a one-value `enum`, the ±2^53 bounds Zod adds to every integer are dropped,
 * and `$schema` is removed. The meaning is unchanged, and the answer is still validated with
 * the original Zod schema.
 */
export function toGeminiSchema(schema: z.ZodType): unknown {
  const simplify = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(simplify);
    if (node === null || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === '$schema') continue;
      if ((key === 'minimum' || key === 'maximum') && Math.abs(value as number) === Number.MAX_SAFE_INTEGER) continue;
      if (key === 'const') out.enum = [value];
      else out[key] = simplify(value);
    }
    return out;
  };
  return simplify(z.toJSONSchema(schema, { target: 'draft-2020-12' }));
}

class GeminiProvider implements AiProvider {
  private readonly client: GoogleGenAI;

  constructor(apiKey: string) {
    // One retry at most (attempts: 2), to keep the user's wait bounded; the SDK retries
    // 408/429/5xx-style failures with backoff.
    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: env.GEMINI_TIMEOUT_MS, retryOptions: { attempts: 2 } },
    });
  }

  async generateStructured<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.output<Schema>> {
    let response: GenerateContentResponse;
    try {
      response = await this.client.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: request.messages.map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        })),
        config: {
          systemInstruction: request.system,
          maxOutputTokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
          responseMimeType: 'application/json',
          responseJsonSchema: toGeminiSchema(request.schema),
        },
      });
    } catch (error) {
      throw describeGeminiError(error);
    }
    return readGeminiResponse(request.schema, response);
  }
}

/**
 * The parsed answer of a finished response. A blocked prompt or answer is 422 AI_REFUSED; any
 * other finish than STOP (MAX_TOKENS, MALFORMED_FUNCTION_CALL, …) leaves no usable JSON:
 * 502 AI_INVALID_OUTPUT.
 */
export function readGeminiResponse<Schema extends z.ZodType>(
  schema: Schema,
  response: Pick<GenerateContentResponse, 'candidates' | 'promptFeedback'>,
): z.output<Schema> {
  if (response.promptFeedback?.blockReason !== undefined) throw refused();
  const candidate = response.candidates?.[0];
  const finish = candidate?.finishReason;
  if (finish !== undefined && BLOCKED.has(finish)) throw refused();
  if (finish !== FinishReason.STOP) {
    console.warn(`Triply AI: unusable answer (finishReason ${String(finish)})`);
    throw invalidOutput();
  }
  // Thought summaries (if any) are not part of the answer.
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
  return parseStructured(schema, text);
}

/** Maps SDK errors to client-safe errors; logs the kind and status only (never content or keys). */
export function describeGeminiError(error: unknown): AppError {
  if (error instanceof ApiError) {
    const status = error.status;
    if (status === 401 || status === 403) {
      console.error(`Triply AI: the Gemini API rejected the key (HTTP ${status}); check GEMINI_API_KEY`);
      return new AppError('Triply AI is not configured correctly', 503, 'SERVICE_NOT_CONFIGURED');
    }
    if (status === 429) {
      console.warn('Triply AI: Gemini rate limit or quota reached (HTTP 429)');
      return new AppError('Triply AI is busy right now. Please try again in a minute.', 503, 'AI_UNAVAILABLE');
    }
    if (status === 400 || status === 404) {
      console.error(`Triply AI: request rejected (HTTP ${status}); check GEMINI_MODEL`);
      return unavailable();
    }
    console.warn(`Triply AI: provider error (HTTP ${String(status)})`);
    return unavailable();
  }
  console.warn('Triply AI: provider request failed');
  return unavailable();
}

let cached: { key: string; provider: AiProvider } | null = null;

/** The Gemini provider for this key (created once per key). */
export function geminiProvider(apiKey: string): AiProvider {
  if (cached?.key !== apiKey) cached = { key: apiKey, provider: new GeminiProvider(apiKey) };
  return cached.provider;
}

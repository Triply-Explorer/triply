/**
 * Triply AI's only connection to a language model: Anthropic's Messages API through the official
 * SDK, called from the backend only. The key comes from ANTHROPIC_API_KEY and nowhere else.
 *
 * Every call asks for a JSON answer that follows a Zod schema (structured outputs). The answer
 * is then parsed and checked against the same schema here, and the services check it again
 * against the real data (places, days, stops) before anything is shown or saved: the model's
 * output is never trusted as is.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { geminiProvider } from '../gemini/gemini.client.js';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface StructuredRequest<Schema extends z.ZodType> {
  /** Stable instructions. */
  system: string;
  /** The conversation; the last turn is the user's. */
  messages: ChatTurn[];
  schema: Schema;
  maxTokens?: number;
}

/** What the services need from a model. Tests replace it with setAiProviderForTests. */
export interface AiProvider {
  generateStructured<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.output<Schema>>;
}

const DEFAULT_MAX_TOKENS = 16_000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const unavailable = () =>
  new AppError('Triply AI is unavailable right now. Please try again in a moment.', 503, 'AI_UNAVAILABLE');
export const invalidOutput = () =>
  new AppError('Triply AI returned an answer that could not be used. Please try again.', 502, 'AI_INVALID_OUTPUT');

/** Parses the model's JSON text against the schema; anything else is AI_INVALID_OUTPUT. */
export function parseStructured<Schema extends z.ZodType>(schema: Schema, text: string): z.output<Schema> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidOutput();
  }
  const result = schema.safeParse(value);
  if (!result.success) throw invalidOutput();
  return result.data;
}

class AnthropicProvider implements AiProvider {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    // The SDK retries connection errors, 408/409/429 and 5xx itself (once here, to keep the
    // user's wait bounded).
    this.client = new Anthropic({ apiKey, timeout: env.ANTHROPIC_TIMEOUT_MS, maxRetries: 1 });
  }

  async generateStructured<Schema extends z.ZodType>(request: StructuredRequest<Schema>): Promise<z.output<Schema>> {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: env.ANTHROPIC_MODEL,
        max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
        system: request.system,
        messages: request.messages,
        // Thinking is left to the model's default (adaptive); effort sets how much it thinks.
        output_config: { effort: env.ANTHROPIC_EFFORT, format: betaZodOutputFormat(request.schema) },
        // If the model declines for policy reasons, the API retries on its default fallback model.
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      });
    } catch (error) {
      throw describeProviderError(error);
    }

    return readStructuredResponse(request.schema, response);
  }
}

/**
 * The parsed answer of a finished response. A refusal is 422 AI_REFUSED; any other stop than
 * end_turn (max_tokens, schema_enforcement_failed, …) leaves no usable JSON: 502 AI_INVALID_OUTPUT.
 */
export function readStructuredResponse<Schema extends z.ZodType>(
  schema: Schema,
  response: Pick<Anthropic.Beta.BetaMessage, 'stop_reason' | 'content'>,
): z.output<Schema> {
  switch (response.stop_reason) {
    case 'end_turn':
      break;
    case 'refusal':
      throw new AppError(
        'Triply AI cannot help with this request. Try rephrasing it as a travel question.',
        422,
        'AI_REFUSED',
      );
    default:
      console.warn(`Triply AI: unusable answer (stop_reason ${String(response.stop_reason)})`);
      throw invalidOutput();
  }
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return parseStructured(schema, text);
}

/** Maps SDK errors to client-safe errors; logs the kind and status only (never content or keys). */
export function describeProviderError(error: unknown): AppError {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    console.error(`Triply AI: the Anthropic API rejected the key (HTTP ${error.status}); check ANTHROPIC_API_KEY`);
    return new AppError('Triply AI is not configured correctly', 503, 'SERVICE_NOT_CONFIGURED');
  }
  if (error instanceof Anthropic.RateLimitError) {
    console.warn('Triply AI: Anthropic rate limit reached');
    return new AppError('Triply AI is busy right now. Please try again in a minute.', 503, 'AI_UNAVAILABLE');
  }
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.NotFoundError) {
    console.error(`Triply AI: request rejected (HTTP ${error.status}); check ANTHROPIC_MODEL`);
    return unavailable();
  }
  if (error instanceof Anthropic.APIError) {
    console.warn(`Triply AI: provider error (HTTP ${String(error.status)})`);
    return unavailable();
  }
  console.warn('Triply AI: provider request failed');
  return unavailable();
}

let cached: { key: string; provider: AiProvider } | null = null;
let override: AiProvider | null = null;

/**
 * The configured provider: AI_PROVIDER if set, else Anthropic when ANTHROPIC_API_KEY is set, else
 * Gemini when GEMINI_API_KEY is set; 503 SERVICE_NOT_CONFIGURED without the chosen provider's key.
 */
export function aiProvider(): AiProvider {
  if (override !== null) return override;
  const choice = env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : 'gemini');
  if (choice === 'gemini') {
    if (!env.GEMINI_API_KEY) throw new AppError('Triply AI is not configured', 503, 'SERVICE_NOT_CONFIGURED');
    return geminiProvider(env.GEMINI_API_KEY);
  }
  const key = env.ANTHROPIC_API_KEY;
  if (!key) throw new AppError('Triply AI is not configured', 503, 'SERVICE_NOT_CONFIGURED');
  if (cached?.key !== key) cached = { key, provider: new AnthropicProvider(key) };
  return cached.provider;
}

/** Tests only: replace the provider (null restores the real one). */
export function setAiProviderForTests(provider: AiProvider | null): void {
  override = provider;
}

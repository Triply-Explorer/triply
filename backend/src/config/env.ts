import dotenv from 'dotenv';
import { z } from 'zod';

// Tests supply their own variables and must never read real credentials from .env
// (VITEST is checked too, because some tests switch NODE_ENV to other values).
if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  dotenv.config({ quiet: true });
}

function isPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'postgresql:' || url.protocol === 'postgres:') && url.hostname !== '';
  } catch {
    return false;
  }
}

// Messages are fixed strings: validation errors must never echo the (secret) value.
const postgresUrl = (name: string) =>
  z.string({ error: `${name} is required` }).refine(isPostgresUrl, {
    error: `${name} must be a valid postgresql:// connection string`,
  });

/**
 * Optional API key: blank means "not configured"; a missing key never prevents startup.
 * `allowDots` is for providers whose keys contain '.' (Google's newer Gemini API keys).
 */
const optionalApiKey = (name: string, allowDots = false) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .regex(
        allowDots ? /^[A-Za-z0-9._-]{8,200}$/ : /^[A-Za-z0-9_-]{8,200}$/,
        `${name} must be 8-200 letters, digits, ${allowDots ? "'.', " : ''}'-' or '_'`,
      )
      .optional(),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1))
    // Browsers send Origin without a path or trailing slash; normalise so CORS matches.
    .transform((origins) => origins.map((origin) => new URL(origin).origin)),

  // Runtime connection (Supabase transaction pooler).
  DATABASE_URL: postgresUrl('DATABASE_URL'),
  // CLI-only connection (Supabase session pooler); read by prisma.config.ts.
  DIRECT_URL: postgresUrl('DIRECT_URL').optional(),
  // Maximum connections this process opens to the pooler.
  DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  // Budget for opening a new pooled connection (TCP + TLS + pooler auth). Generous because
  // after an idle period the first request pays the full handshake; failures surface as 503.
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(15_000),
  // How long an unused connection stays in the pool before it is closed (never 0 = forever).
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(120_000),
  // Client-side limit per query; a dead socket fails after this instead of hanging.
  DB_QUERY_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(10_000),
  // TCP keepalive on pool sockets so NATs/firewalls keep idle connections open and dead peers are detected.
  DB_KEEPALIVE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  DB_KEEPALIVE_INITIAL_DELAY_MS: z.coerce.number().int().min(1_000).max(300_000).default(10_000),
  // Optional path to a PEM CA bundle for verifying the database TLS certificate.
  DB_SSL_CA_PATH: z.string().min(1).optional(),
  // Optional contact (URL or e-mail) for the User-Agent of outbound API calls (Wikimedia policy).
  EXTERNAL_API_CONTACT: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .regex(/^[^\u0000-\u001f\u007f()]+$/, 'EXTERNAL_API_CONTACT must not contain control characters or parentheses')
    .optional(),
  // Optional provider keys. Without them /images answers an empty list and /places 503.
  UNSPLASH_ACCESS_KEY: optionalApiKey('UNSPLASH_ACCESS_KEY'),
  GEOAPIFY_API_KEY: optionalApiKey('GEOAPIFY_API_KEY'),

  // Authentication. Without JWT_ACCESS_SECRET the auth, profile and favorites endpoints answer
  // 503 SERVICE_NOT_CONFIGURED; the public catalog keeps working.
  JWT_ACCESS_SECRET: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters').max(512).optional(),
  ),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  // SameSite of the refresh cookie: lax when frontend and API share a site, none for
  // separate sites (then the cookie is always Secure).
  AUTH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  // Number of reverse proxies in front of the API (for the client IP used by rate limiting).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Register/login/password attempts per IP per 15 minutes (refresh/logout: 6x).
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(10),
  // Invitation preview/accept requests (token guessing) and invitation creation per IP per 15 minutes.
  INVITE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(30),

  // Triply AI (Anthropic Claude), called from the backend only. Without ANTHROPIC_API_KEY the
  // /ai endpoints answer 503 SERVICE_NOT_CONFIGURED and everything else keeps working. The key is
  // read from this variable only: no other credential source (such as a CLI login) is used.
  ANTHROPIC_API_KEY: optionalApiKey('ANTHROPIC_API_KEY'),
  // Model id (https://platform.claude.com/docs/en/about-claude/models/overview). Change it here,
  // not in code; the model must support structured outputs.
  ANTHROPIC_MODEL: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{2,79}$/, 'ANTHROPIC_MODEL must be a model id such as claude-opus-5-6')
    .default('claude-opus-5-6'),
  // How much the model thinks before answering: higher is slower and costs more output tokens.
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  // Upper bound for one model call (milliseconds), retries excluded.
  ANTHROPIC_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(600_000).default(120_000),
  // Triply AI through Google Gemini, called from the backend only. Used when ANTHROPIC_API_KEY is
  // not set (or AI_PROVIDER=gemini). The key is read from this variable only.
  GEMINI_API_KEY: optionalApiKey('GEMINI_API_KEY', true),
  // Model id (https://ai.google.dev/gemini-api/docs/models); it must support JSON schema output.
  GEMINI_MODEL: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{2,79}$/, 'GEMINI_MODEL must be a model id such as gemini-3.8-flash')
    .default('gemini-3.5-flash-lite'),
  // Upper bound for one Gemini call (milliseconds), retries excluded.
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(600_000).default(120_000),
  // Optional: force the provider. Unset: Anthropic when ANTHROPIC_API_KEY is set, else Gemini.
  AI_PROVIDER: z.enum(['anthropic', 'gemini']).optional(),
  // Triply AI requests (city suggestions, itinerary generation, chat) per user per 15 minutes.
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(30),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const details = z.prettifyError(result.error);
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}

export const env = loadEnv();

export const isProduction = env.NODE_ENV === 'production';

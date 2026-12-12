const SAFE_TOKEN = /^[A-Za-z0-9_.-]{1,64}$/;
const MAX_CAUSE_DEPTH = 5;

/**
 * Builds a log-safe summary of a database error.
 *
 * Driver and Prisma error messages can contain hostnames, usernames or whole
 * connection strings, so messages are never included. Only the error class name
 * and machine-readable codes (e.g. ECONNREFUSED, 28P01, P1001,
 * SELF_SIGNED_CERT_IN_CHAIN) are kept, which is enough to diagnose a failure.
 */
export function describeDatabaseError(error: unknown): string {
  const codes = new Set<string>();
  let name = 'UnknownError';
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current instanceof Object; depth++) {
    const candidate = current as Record<string, unknown>;

    if (depth === 0 && current instanceof Error && SAFE_TOKEN.test(current.name)) {
      name = current.name;
    }

    for (const key of ['code', 'kind', 'errorCode'] as const) {
      const value = candidate[key];
      if (typeof value === 'string' && SAFE_TOKEN.test(value)) {
        codes.add(value);
      }
    }

    // Prisma keeps the driver error under meta.driverAdapterError; others use `cause`.
    const meta = candidate['meta'];
    current =
      candidate['cause'] ??
      (meta instanceof Object ? (meta as Record<string, unknown>)['driverAdapterError'] : undefined);
  }

  return codes.size > 0 ? `${name} [${[...codes].join(', ')}]` : name;
}

const DATABASE_ERROR_NAMES = /^(PrismaClient\w*Error|DriverAdapterError|DatabaseError)$/;
const NETWORK_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE']);

/**
 * True for errors raised by Prisma, the driver adapter or the network layer below it.
 * The API answers these with 503 DATABASE_UNAVAILABLE and logs only describeDatabaseError().
 */
export function isDatabaseError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as Error & { code?: unknown }).code;
  return DATABASE_ERROR_NAMES.test(error.name) || (typeof code === 'string' && NETWORK_ERROR_CODES.has(code));
}

import type { NextFunction, Request, Response } from 'express';
import { isProduction } from '../config/env.js';
import type { ApiErrorResponse } from '../types/api.js';
import { AppError, type ErrorCode, type ErrorDetail } from '../utils/AppError.js';
import { describeDatabaseError, isDatabaseError } from '../utils/databaseError.js';
import { ExternalServiceError } from '../integrations/externalServiceError.js';

/**
 * Shape of errors raised by Express's built-in body parser
 * (malformed JSON, payload too large, ...). These carry an HTTP status and
 * `expose: true` when the message is safe to show to the client.
 */
interface HttpError extends Error {
  status?: number;
  statusCode?: number;
  expose?: boolean;
  type?: string;
}

interface ResolvedError {
  statusCode: number;
  message: string;
  code: ErrorCode;
  details?: ErrorDetail[];
}

const HTTP_STATUS_CODES: Readonly<Record<number, ErrorCode>> = {
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
};

function resolveError(err: unknown): ResolvedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    };
  }

  if (err instanceof ExternalServiceError) {
    return { statusCode: 502, message: 'External service unavailable', code: 'UPSTREAM_ERROR' };
  }

  if (isDatabaseError(err)) {
    return { statusCode: 503, message: 'Database connection unavailable', code: 'DATABASE_UNAVAILABLE' };
  }

  if (err instanceof Error) {
    const httpErr = err as HttpError;
    const statusCode = httpErr.statusCode ?? httpErr.status;

    if (httpErr.type === 'entity.parse.failed') {
      return { statusCode: 400, message: 'Malformed JSON in request body', code: 'MALFORMED_JSON' };
    }

    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      return {
        statusCode,
        message: httpErr.expose ? httpErr.message : 'Bad request',
        code: HTTP_STATUS_CODES[statusCode] ?? 'BAD_REQUEST',
      };
    }
  }

  return { statusCode: 500, message: 'Internal server error', code: 'INTERNAL_ERROR' };
}

/** A path segment logged as-is: a plain lower-case word or an API version (v1). */
const PLAIN_SEGMENT = /^(?:[a-z][a-z-]{0,39}|v\d{1,2})$/;

/**
 * The request's route for logs, e.g. /api/v1/trips/:tripId/ai/chat. Every path segment that is
 * not a plain word is masked; when a route handler was reached, its pattern replaces the last
 * segments, so parameters keep their names. Never the query string, ids, tokens or e-mail
 * addresses. (Express resets baseUrl before the final error handler, so originalUrl is used.)
 */
export function routeForLog(req: Pick<Request, 'originalUrl'> & { route?: { path?: unknown } }): string {
  const segments = (req.originalUrl.split('?')[0] ?? '')
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => (PLAIN_SEGMENT.test(segment) ? segment : ':param'));
  const pattern = req.route?.path;
  if (typeof pattern === 'string') {
    const tail = pattern.split('/').filter((segment) => segment !== '');
    if (tail.length <= segments.length) segments.splice(segments.length - tail.length, tail.length, ...tail);
  }
  return `/${segments.join('/')}`;
}

/**
 * Prisma's fixed P2028 (interactive transaction) messages, matched by fragment. Only the fixed
 * text on the right is logged, never the error's own message.
 */
const TRANSACTION_ERRORS: readonly (readonly [string, string])[] = [
  ['Unable to start a transaction in the given time', 'Unable to start a transaction in the given time (maxWait)'],
  ['expired transaction', 'A query was run on an expired transaction (timeout)'],
  ['Transaction already closed', 'Transaction already closed'],
  ['Transaction not found', 'Transaction not found'],
];

/** The fixed description of a P2028 error, or undefined for any other error. */
export function transactionErrorDetail(err: unknown): string | undefined {
  if (!(err instanceof Error) || (err as Error & { code?: unknown }).code !== 'P2028') return undefined;
  return TRANSACTION_ERRORS.find(([fragment]) => err.message.includes(fragment))?.[1] ?? 'Transaction API error (other)';
}

// Express recognises error handlers by their four parameters, so `_next` must stay.
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response<ApiErrorResponse>,
  _next: NextFunction,
): void {
  const { statusCode, ...rest } = resolveError(err);

  if (err instanceof ExternalServiceError) {
    // Provider, kind and status only: no URLs or response bodies.
    console.warn(err.message);
  } else if (err instanceof AppError && err.code === 'SERVICE_NOT_CONFIGURED') {
    // Expected configuration state, not a crash: no stack trace.
    console.warn(err.message);
  } else if (statusCode >= 500) {
    // Database error messages can contain hosts or connection strings: log codes only.
    if (isDatabaseError(err)) {
      // Method, route pattern, error codes and, for P2028, a fixed description: no request data.
      const detail = transactionErrorDetail(err);
      console.error(
        `Database request failed: ${req.method} ${routeForLog(req)}: ${describeDatabaseError(err)}${detail === undefined ? '' : ` (${detail})`}`,
      );
    } else {
      console.error(err);
    }
  }

  const body: ApiErrorResponse = { success: false, ...rest };

  if (!isProduction && err instanceof Error && err.stack && !isDatabaseError(err) && !(err instanceof ExternalServiceError)) {
    body.stack = err.stack;
  }

  res.status(statusCode).json(body);
}

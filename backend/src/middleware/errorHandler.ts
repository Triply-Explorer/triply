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

// Express recognises error handlers by their four parameters, so `_next` must stay.
export function errorHandler(
  err: unknown,
  _req: Request,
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
      console.error('Database request failed:', describeDatabaseError(err));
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

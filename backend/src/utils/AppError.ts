/** Machine-readable error codes (api-contract §3). The frontend branches on these. */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'MALFORMED_JSON'
  | 'BAD_REQUEST'
  | 'ROUTE_NOT_FOUND'
  | 'DESTINATION_NOT_FOUND'
  | 'COUNTRY_NOT_FOUND'
  | 'RESOURCE_NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INTERNAL_ERROR'
  | 'UPSTREAM_ERROR'
  | 'DATABASE_UNAVAILABLE'
  | 'SERVICE_NOT_CONFIGURED'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'INVITATION_EXPIRED'
  | 'INVITATION_NOT_PENDING'
  | 'RATE_LIMITED'
  // Triply AI: the model provider is down or rate limited (503), its answer was unusable (502),
  // it declined the request (422); a proposal expired (410), the trip changed since it was made
  // (409), or it removes stops and the removal was not confirmed (409).
  | 'AI_UNAVAILABLE'
  | 'AI_INVALID_OUTPUT'
  | 'AI_REFUSED'
  | 'PROPOSAL_EXPIRED'
  | 'PROPOSAL_STALE'
  | 'CONFIRMATION_REQUIRED'
  // A complete itinerary for a saved trip: the trip has no cities yet or is longer than Triply AI
  // plans (422), or it already has stops and the request did not ask to replace them (409).
  | 'TRIP_HAS_NO_CITIES'
  | 'TRIP_TOO_LONG'
  | 'ITINERARY_EXISTS';

export interface ErrorDetail {
  field: string;
  message: string;
}

/**
 * An expected, client-facing error. Its message is safe to send in responses.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: ErrorDetail[];

  constructor(message: string, statusCode = 500, code?: ErrorCode, details?: ErrorDetail[]) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code ?? defaultCode(statusCode);
    if (details !== undefined) {
      this.details = details;
    }
  }
}

function defaultCode(statusCode: number): ErrorCode {
  if (statusCode === 404) return 'ROUTE_NOT_FOUND';
  if (statusCode >= 400 && statusCode < 500) return 'BAD_REQUEST';
  return 'INTERNAL_ERROR';
}

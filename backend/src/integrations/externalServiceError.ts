export type ExternalServiceErrorKind = 'TIMEOUT' | 'UNAVAILABLE' | 'RATE_LIMITED' | 'BAD_RESPONSE';

/**
 * A failed call to an external provider. Messages never contain URLs or response bodies,
 * so the error is safe to log. The API answers it with 502 UPSTREAM_ERROR.
 */
export class ExternalServiceError extends Error {
  public readonly provider: string;
  public readonly kind: ExternalServiceErrorKind;
  public readonly status: number | undefined;

  constructor(provider: string, kind: ExternalServiceErrorKind, status?: number) {
    super(`${provider} request failed: ${kind}${status === undefined ? '' : ` (HTTP ${status})`}`);
    this.name = 'ExternalServiceError';
    this.provider = provider;
    this.kind = kind;
    this.status = status;
  }
}

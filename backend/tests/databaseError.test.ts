import { describe, expect, it } from 'vitest';
import { describeDatabaseError, isDatabaseError } from '../src/utils/databaseError.js';

describe('describeDatabaseError', () => {
  it('keeps the error name and code but drops the message', () => {
    const error = Object.assign(
      new Error('connect ECONNREFUSED db.secret-host.example.com:5432'),
      { code: 'ECONNREFUSED' },
    );

    const summary = describeDatabaseError(error);

    expect(summary).toBe('Error [ECONNREFUSED]');
    expect(summary).not.toContain('secret-host');
  });

  it('follows Prisma driver adapter errors', () => {
    const error = Object.assign(new Error('raw query failed'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2010',
      meta: { driverAdapterError: { cause: { kind: 'TlsConnectionError', reason: 'secret reason' } } },
    });

    expect(describeDatabaseError(error)).toBe('PrismaClientKnownRequestError [P2010, TlsConnectionError]');
  });

  it('follows the standard cause chain', () => {
    const cause = Object.assign(new Error('inner'), { code: '28P01' });
    const error = new Error('outer', { cause });

    expect(describeDatabaseError(error)).toBe('Error [28P01]');
  });

  it('ignores code values that could carry sensitive text', () => {
    const error = Object.assign(new Error('x'), { code: 'postgresql://user:pw@host/db' });

    expect(describeDatabaseError(error)).toBe('Error');
  });

  it('handles non-error values', () => {
    expect(describeDatabaseError('postgresql://user:pw@host/db')).toBe('UnknownError');
    expect(describeDatabaseError(undefined)).toBe('UnknownError');
  });
});

describe('node-postgres connection errors (plain Error, no code)', () => {
  it.each([
    ['Connection terminated due to connection timeout', 'PG_CONNECT_TIMEOUT'],
    ['timeout exceeded when trying to connect', 'PG_POOL_CONNECT_TIMEOUT'],
    ['Connection terminated unexpectedly', 'PG_CONNECTION_TERMINATED'],
    ['Query read timeout', 'PG_QUERY_TIMEOUT'],
  ])('"%s" is a database error (503) labelled %s', (message, label) => {
    const error = new Error(message, { cause: new Error('Connection terminated unexpectedly') });

    expect(isDatabaseError(error)).toBe(true);
    expect(describeDatabaseError(error)).toBe(`Error [${label}${label === 'PG_CONNECTION_TERMINATED' ? '' : ', PG_CONNECTION_TERMINATED'}]`);
  });

  it('matches exact messages only, so unrelated errors stay 500 and messages never leak', () => {
    const error = new Error('Connection terminated due to connection timeout at secret-host.example.com');

    expect(isDatabaseError(error)).toBe(false);
    expect(isDatabaseError(new Error('Something else'))).toBe(false);
    expect(describeDatabaseError(error)).toBe('Error');
  });
});

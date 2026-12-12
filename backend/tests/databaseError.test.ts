import { describe, expect, it } from 'vitest';
import { describeDatabaseError } from '../src/utils/databaseError.js';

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

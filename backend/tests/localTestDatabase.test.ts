import { describe, expect, it } from 'vitest';
import {
  UnsafeTestDatabaseError,
  assertLocalTestDatabaseUrl,
  readLocalTestDatabaseUrl,
} from './integration/localTestDatabase.js';

// Pure checks of the integration-suite guard. No database is contacted.
const LOCAL = 'postgresql://user:secret@127.0.0.1:55439/triply_catalog_test';

describe('local test database guard', () => {
  it.each([
    LOCAL,
    'postgresql://user:secret@localhost:5433/test',
    'postgres://user:secret@[::1]:5433/my_test_db',
  ])('accepts the local test URL %s', (url) => {
    expect(assertLocalTestDatabaseUrl(url, {})).toBe(url);
  });

  it.each([
    ['a Supabase host', 'postgresql://u:p@db.abcdefghij.supabase.co:5432/test'],
    ['a Supabase pooler host', 'postgresql://u:p@aws-0-eu-central-1.pooler.supabase.com:6543/postgres_test'],
    ['a LAN host', 'postgresql://u:p@192.168.1.20:5432/test'],
    ['a non-test database name', 'postgresql://u:p@127.0.0.1:5432/postgres'],
    ['another scheme', 'mysql://u:p@127.0.0.1:3306/test'],
    ['an invalid URL', 'not a url'],
  ])('rejects %s', (_label, url) => {
    expect(() => assertLocalTestDatabaseUrl(url, {})).toThrow(UnsafeTestDatabaseError);
  });

  it.each(['DATABASE_URL', 'DIRECT_URL'])('rejects a URL equal to %s', (name) => {
    expect(() => assertLocalTestDatabaseUrl(LOCAL, { [name]: LOCAL })).toThrow(/must not equal/);
  });

  it('never includes the URL (or its password) in the error message', () => {
    try {
      assertLocalTestDatabaseUrl('postgresql://u:topsecret@db.example.com:5432/test', {});
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('topsecret');
      expect(String(error)).not.toContain('db.example.com');
    }
  });

  it('returns undefined (suite disabled) when the variable is missing or blank', () => {
    expect(readLocalTestDatabaseUrl({})).toBeUndefined();
    expect(readLocalTestDatabaseUrl({ TRIPLY_TEST_DATABASE_URL: '  ' })).toBeUndefined();
  });

  it('does not fall back to DATABASE_URL or DIRECT_URL', () => {
    expect(readLocalTestDatabaseUrl({ DATABASE_URL: LOCAL, DIRECT_URL: LOCAL })).toBeUndefined();
  });
});

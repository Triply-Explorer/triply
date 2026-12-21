/**
 * Opt-in HTTP integration suite for invitation links (api-contract §7.13; npm run test:db, local
 * disposable DB only). Owner invites, the link is previewed and accepted by someone else, editors edit, viewers
 * only read, nobody but the owner deletes, invitations are single-use, revocable and expire,
 * and outsiders see nothing. Seeds the featured cities and removes every row it created.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCatalogSeed } from '../../src/seed/catalogSeed.js';
import { loadCatalogSeed } from '../../src/seed/catalogSeedData.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from './localTestDatabase.js';

const connectionString = readLocalTestDatabaseUrl();
if (connectionString === undefined) {
  throw new Error(`${TEST_DATABASE_URL_VARIABLE} must be set to run the database integration suite.`);
}
process.env['DATABASE_URL'] = 'postgresql://unused:unused@127.0.0.1:1/unused_test';

const testPrisma = vi.hoisted(async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('../../src/generated/prisma/client.js');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env['TRIPLY_TEST_DATABASE_URL'] }) });
});
vi.mock('../../src/config/database.js', async () => ({ prisma: await testPrisma, disconnectDatabase: vi.fn() }));

const { app } = await import('../../src/app.js');

const client = new pg.Client({ connectionString });
const dir = new URL('../../prisma/seed-data/', import.meta.url);
const fullSeed = loadCatalogSeed(fileURLToPath(new URL('countries.json', dir)), fileURLToPath(new URL('cities.json', dir)));
const seed = { countries: fullSeed.countries, cities: fullSeed.cities.filter((city) => city.isFeatured) };

const BROWSER = { Origin: 'http://localhost:5173', 'X-Requested-With': 'XMLHttpRequest' };
const PASSWORD = 'correct horse battery';
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

async function register(email: string, displayName: string): Promise<{ token: string; id: string }> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return { token: res.body.data.accessToken, id: res.body.data.user.id };
}

const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
const count = async (sql: string, params: unknown[] = []) => Number((await client.query<{ n: string }>(sql, params)).rows[0]!.n);
const tripRow = async (id: string) => (await client.query('SELECT name, start_date::text, end_date::text, updated_at FROM trips WHERE id = $1', [id])).rows[0];

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM trip_invites');
  await client.query('DELETE FROM trip_invitations');
  await client.query('DELETE FROM trip_members');
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM favorites');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

/** Everything the API process writes to the console during the suite (tokens must never appear). */
const logged: string[] = [];

describe('shared trips against PostgreSQL', () => {
  type Account = { token: string; id: string };
  let owner: Account;
  let editor: Account;
  let viewer: Account;
  let outsider: Account;
  let tripId: string;
  const tokens: string[] = [];

  async function invite(role: 'editor' | 'viewer', as: Account = owner, extra: object = {}) {
    const res = await request(app).post(`/api/v1/trips/${tripId}/invite-links`).set(authed(as.token)).send({ role, ...extra });
    if (res.status === 201) tokens.push(res.body.data.token);
    return res;
  }
  const preview = (token: string) => request(app).post('/api/v1/invitations/preview').send({ token });
  const accept = (token: string, as: Account) =>
    request(app).post('/api/v1/invitations/accept').set(authed(as.token)).send({ token });

  beforeAll(async () => {
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : String(arg))).join(' '));
      });
    }
    await client.connect();
    const { rows } = await client.query<{ n: string }>(
      'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) + (SELECT count(*) FROM trips) AS n',
    );
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
    owner = await register('owner.sharing@example.test', 'Olive Owner');
    editor = await register('editor.sharing@example.test', 'Eddie Editor');
    viewer = await register('viewer.sharing@example.test', 'Vera Viewer');
    outsider = await register('outsider.sharing@example.test', 'Otto Outsider');
    const created = await request(app)
      .post('/api/v1/trips')
      .set(authed(owner.token))
      .send({ name: 'Rome & Paris', startDate: '2027-05-06', endDate: '2027-05-12', cityIds: ['rome', 'paris'] });
    expect(created.status).toBe(201);
    tripId = created.body.data.id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('ownership', () => {
    it('the owner is trips.user_id, not a member row, and the trip reports role OWNER', async () => {
      expect(await count('SELECT count(*) AS n FROM trip_members WHERE trip_id = $1', [tripId])).toBe(0);
      const res = await request(app).get(`/api/v1/trips/${tripId}`).set(authed(owner.token));
      expect(res.status).toBe(200);
      expect(res.body.data.role).toBe('OWNER');
    });

    it('the database refuses an invitation link for OWNER', async () => {
      await expect(
        client.query(
          `INSERT INTO trip_invites (trip_id, created_by, role, token_hash, expires_at) VALUES ($1, $2, 'OWNER', $3, now() + interval '1 day')`,
          [tripId, owner.id, sha256('x')],
        ),
      ).rejects.toThrow(/invalid input value for enum trip_role/);
    });
  });

  describe('owner creates an invitation; the link is previewed and accepted', () => {
    let editorToken: string;

    it('creates an editor invitation valid for 7 days; the token is shown once and only its hash is stored', async () => {
      const res = await invite('editor');
      expect(res.status).toBe(201);
      const data = res.body.data;
      editorToken = data.token;
      expect(editorToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(data).toMatchObject({ role: 'editor', status: 'pending', acceptedAt: null, revokedAt: null, acceptedBy: null });
      const days = (Date.parse(data.expiresAt) - Date.parse(data.createdAt)) / 86_400_000;
      expect(days).toBeCloseTo(7, 5);

      const stored = await client.query('SELECT * FROM trip_invites WHERE id = $1', [data.id]);
      expect(stored.rows[0].token_hash).toBe(sha256(editorToken));
      expect(JSON.stringify(stored.rows[0])).not.toContain(editorToken);

      const list = await request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(owner.token));
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(JSON.stringify(list.body)).not.toContain(editorToken);
      expect(list.body.data[0]).not.toHaveProperty('token');
    });

    it('previews the link without signing in, showing no e-mail and no ids', async () => {
      const res = await preview(editorToken);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.data).toEqual({
        trip: {
          name: 'Rome & Paris',
          startDate: '2027-05-06',
          endDate: '2027-05-12',
          destinations: [
            { name: 'Rome', country: 'Italy', countryCode: 'IT' },
            { name: 'Paris', country: 'France', countryCode: 'FR' },
          ],
        },
        role: 'editor',
        invitedBy: { displayName: 'Olive Owner' },
        expiresAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toMatch(/@example\.test|owner\.sharing/);
      expect(JSON.stringify(res.body)).not.toContain(tripId);
    });

    it('the owner cannot accept their own invitation, and that leaves it pending', async () => {
      const res = await accept(editorToken, owner);
      expect(res.status).toBe(409);
      expect((await preview(editorToken)).status).toBe(200);
    });

    it('another user accepts it and joins as editor, in one step', async () => {
      const res = await accept(editorToken, editor);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: tripId, name: 'Rome & Paris', role: 'EDITOR' });
      const row = (
        await client.query('SELECT m.role, m.invite_id, i.accepted_by, i.accepted_at FROM trip_members m JOIN trip_invites i ON i.id = m.invite_id WHERE m.trip_id = $1 AND m.user_id = $2', [tripId, editor.id])
      ).rows[0];
      expect(row.role).toBe('EDITOR');
      expect(row.accepted_by).toBe(editor.id);
      expect(row.accepted_at).not.toBeNull();
    });

    it('the used token is refused for preview and for a second accept', async () => {
      const again = await preview(editorToken);
      expect(again.status).toBe(410);
      expect(again.body.code).toBe('INVITATION_NOT_PENDING');
      const reuse = await accept(editorToken, outsider);
      expect(reuse.status).toBe(410);
      expect(reuse.body.code).toBe('INVITATION_NOT_PENDING');
      expect(await count('SELECT count(*) AS n FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, outsider.id])).toBe(0);
    });

    it('an accepted invitation cannot be revoked (409) and is listed as accepted with the name only', async () => {
      const list = await request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(owner.token));
      const accepted = list.body.data.find((i: { status: string }) => i.status === 'accepted');
      expect(accepted.acceptedBy).toEqual({ displayName: 'Eddie Editor' });
      const res = await request(app).delete(`/api/v1/trips/${tripId}/invite-links/${accepted.id}`).set(authed(owner.token));
      expect(res.status).toBe(409);
    });
  });

  describe('viewer joins; the same person cannot be added twice', () => {
    it('two concurrent accepts of one viewer link: exactly one joins', async () => {
      const res = await invite('viewer');
      const token = res.body.data.token;
      const results = await Promise.all([accept(token, viewer), accept(token, outsider)]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 410]);
      const winner = results[0]!.status === 200 ? viewer : outsider;
      expect(await count('SELECT count(*) AS n FROM trip_invites WHERE id = $1 AND accepted_at IS NOT NULL', [res.body.data.id])).toBe(1);
      // Keep the cast as planned: if the outsider won, swap them.
      if (winner === outsider) {
        await client.query('DELETE FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, outsider.id]);
        const second = await invite('viewer');
        expect((await accept(second.body.data.token, viewer)).status).toBe(200);
      }
      expect(await count(`SELECT count(*) AS n FROM trip_members WHERE trip_id = $1 AND user_id = $2 AND role = 'VIEWER'`, [tripId, viewer.id])).toBe(1);
    });

    it('a member gets 409, keeps their role, and leaves the link pending', async () => {
      const res = await invite('editor');
      const token = res.body.data.token;
      const again = await accept(token, viewer);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('CONFLICT');
      expect(await count(`SELECT count(*) AS n FROM trip_members WHERE trip_id = $1 AND user_id = $2`, [tripId, viewer.id])).toBe(1);
      expect((await preview(token)).status).toBe(200);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/invite-links/${res.body.data.id}`).set(authed(owner.token))).status).toBe(204);
      await expect(
        client.query(`INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'EDITOR')`, [tripId, viewer.id]),
      ).rejects.toThrow(/trip_members_pkey/);
    });

    it('lists the owner and the members (joined by link), without e-mail addresses to a viewer', async () => {
      const res = await request(app).get(`/api/v1/trips/${tripId}/members`).set(authed(viewer.token));
      expect(res.status).toBe(200);
      expect(res.body.data.owner).toEqual({ userId: owner.id, displayName: 'Olive Owner' });
      expect(res.body.data.members.map((m: { displayName: string; role: string }) => [m.displayName, m.role])).toEqual([
        ['Eddie Editor', 'EDITOR'],
        ['Vera Viewer', 'VIEWER'],
      ]);
      expect(res.body.data.invitations).toEqual([]);
      expect(JSON.stringify(res.body)).not.toContain('@');
    });

    it('shared trips appear in each traveller\'s list with their role', async () => {
      for (const [account, role] of [[owner, 'OWNER'], [editor, 'EDITOR'], [viewer, 'VIEWER']] as const) {
        const res = await request(app).get('/api/v1/trips').set(authed(account.token));
        expect(res.status).toBe(200);
        expect(res.body.meta.total).toBe(1);
        expect(res.body.data[0]).toMatchObject({ id: tripId, role });
      }
      const none = await request(app).get('/api/v1/trips').set(authed(outsider.token));
      expect(none.body.data).toEqual([]);
      expect(none.body.meta.total).toBe(0);
    });
  });

  describe('editor edits; viewer only reads; only the owner deletes', () => {
    it('the editor changes the details and the cities', async () => {
      const put = await request(app).patch(`/api/v1/trips/${tripId}`).set(authed(editor.token)).send({ name: 'Rome, Paris & Tokyo' });
      expect(put.status).toBe(200);
      expect(put.body.data).toMatchObject({ name: 'Rome, Paris & Tokyo', role: 'EDITOR' });
      const add = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(editor.token)).send({ cityId: 'tokyo' });
      expect(add.status).toBe(201);
      const remove = await request(app).delete(`/api/v1/trips/${tripId}/destinations/${add.body.data.id}`).set(authed(editor.token));
      expect(remove.status).toBe(204);
      expect((await tripRow(tripId)).name).toBe('Rome, Paris & Tokyo');
    });

    it('the viewer reads the trip but every change is 403 and nothing is written', async () => {
      const read = await request(app).get(`/api/v1/trips/${tripId}`).set(authed(viewer.token));
      expect(read.status).toBe(200);
      expect(read.body.data.role).toBe('VIEWER');
      const before = await tripRow(tripId);
      const links = await count('SELECT count(*) AS n FROM trip_destinations WHERE trip_id = $1', [tripId]);
      const linkId = read.body.data.destinations[0].id;

      const attempts = [
        request(app).put(`/api/v1/trips/${tripId}`).set(authed(viewer.token)).send({ name: 'Mine now' }),
        request(app).patch(`/api/v1/trips/${tripId}`).set(authed(viewer.token)).send({ endDate: '2027-05-20' }),
        request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(viewer.token)).send({ cityId: 'tokyo' }),
        request(app).delete(`/api/v1/trips/${tripId}/destinations/${linkId}`).set(authed(viewer.token)),
        request(app).delete(`/api/v1/trips/${tripId}`).set(authed(viewer.token)),
        request(app).post(`/api/v1/trips/${tripId}/invite-links`).set(authed(viewer.token)).send({ role: 'viewer' }),
        request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(viewer.token)),
        request(app).delete(`/api/v1/trips/${tripId}/members/${editor.id}`).set(authed(viewer.token)),
      ];
      for (const res of await Promise.all(attempts)) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
      expect(await tripRow(tripId)).toEqual(before);
      expect(await count('SELECT count(*) AS n FROM trip_destinations WHERE trip_id = $1', [tripId])).toBe(links);
    });

    it('the editor cannot delete the trip, invite, or remove travellers', async () => {
      const del = await request(app).delete(`/api/v1/trips/${tripId}`).set(authed(editor.token));
      expect(del.status).toBe(403);
      expect((await invite('viewer', editor)).status).toBe(403);
      expect((await request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(editor.token))).status).toBe(403);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${viewer.id}`).set(authed(editor.token))).status).toBe(403);
      expect(await count('SELECT count(*) AS n FROM trips WHERE id = $1', [tripId])).toBe(1);
    });

    it('the owner cannot leave (403) and is not a member that could be removed (404)', async () => {
      expect((await request(app).post(`/api/v1/trips/${tripId}/leave`).set(authed(owner.token))).status).toBe(403);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${owner.id}`).set(authed(owner.token))).status).toBe(404);
      expect(await count('SELECT count(*) AS n FROM trips WHERE id = $1 AND user_id = $2', [tripId, owner.id])).toBe(1);
    });
  });

  describe('revoked and expired invitations', () => {
    it('the owner revokes a pending link (twice is fine); preview and accept are then refused', async () => {
      const res = await invite('viewer');
      const { id, token } = res.body.data;
      const revoke = () => request(app).delete(`/api/v1/trips/${tripId}/invite-links/${id}`).set(authed(owner.token));
      expect((await revoke()).status).toBe(204);
      expect((await revoke()).status).toBe(204);
      const seen = await preview(token);
      expect(seen.status).toBe(410);
      expect(seen.body.code).toBe('INVITATION_NOT_PENDING');
      const join = await accept(token, outsider);
      expect(join.status).toBe(410);
      expect(await count('SELECT count(*) AS n FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, outsider.id])).toBe(0);
    });

    it('an expired link is refused for preview and accept', async () => {
      const res = await invite('editor', owner, { expiresInDays: 1 });
      const { id, token } = res.body.data;
      await client.query(`UPDATE trip_invites SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE id = $1`, [id]);
      const seen = await preview(token);
      expect(seen.status).toBe(410);
      expect(seen.body.code).toBe('INVITATION_EXPIRED');
      const join = await accept(token, outsider);
      expect(join.status).toBe(410);
      expect(join.body.code).toBe('INVITATION_EXPIRED');
      const list = await request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(owner.token));
      expect(list.body.data.find((i: { id: string }) => i.id === id).status).toBe('expired');
    });

    it('an unknown, well-formed token is 404 and a malformed one 400', async () => {
      const unknown = await preview('B'.repeat(43));
      expect(unknown.status).toBe(404);
      expect((await accept('B'.repeat(43), outsider)).status).toBe(404);
      expect((await preview('short')).status).toBe(400);
    });

    it('a trip has at most 20 open invitations', async () => {
      const open = await count(
        'SELECT count(*) AS n FROM trip_invites WHERE trip_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()',
        [tripId],
      );
      for (let i = open; i < 20; i += 1) expect((await invite('viewer')).status).toBe(201);
      const over = await invite('viewer');
      expect(over.status).toBe(409);
      await client.query('UPDATE trip_invites SET revoked_at = now() WHERE trip_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL', [tripId]);
    });
  });

  describe('outsiders', () => {
    it('see a shared trip exactly like a trip that does not exist (404), and cannot change it', async () => {
      const attempts = [
        request(app).get(`/api/v1/trips/${tripId}`).set(authed(outsider.token)),
        request(app).patch(`/api/v1/trips/${tripId}`).set(authed(outsider.token)).send({ name: 'x' }),
        request(app).delete(`/api/v1/trips/${tripId}`).set(authed(outsider.token)),
        request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(outsider.token)).send({ cityId: 'tokyo' }),
        request(app).get(`/api/v1/trips/${tripId}/members`).set(authed(outsider.token)),
        request(app).post(`/api/v1/trips/${tripId}/leave`).set(authed(outsider.token)),
        request(app).get(`/api/v1/trips/${tripId}/invite-links`).set(authed(outsider.token)),
        request(app).post(`/api/v1/trips/${tripId}/invite-links`).set(authed(outsider.token)).send({ role: 'editor' }),
      ];
      for (const res of await Promise.all(attempts)) {
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('RESOURCE_NOT_FOUND');
      }
      expect((await tripRow(tripId)).name).toBe('Rome, Paris & Tokyo');
    });

    it('cannot accept an invitation without signing in', async () => {
      const res = await request(app).post('/api/v1/invitations/accept').send({ token: 'C'.repeat(43) });
      expect(res.status).toBe(401);
    });
  });

  describe('leaving, removing and deleting', () => {
    it('a viewer leaves; the owner removes the editor; both lose access', async () => {
      expect((await request(app).post(`/api/v1/trips/${tripId}/leave`).set(authed(viewer.token))).status).toBe(204);
      expect((await request(app).get(`/api/v1/trips/${tripId}`).set(authed(viewer.token))).status).toBe(404);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${editor.id}`).set(authed(owner.token))).status).toBe(204);
      expect((await request(app).get(`/api/v1/trips/${tripId}`).set(authed(editor.token))).status).toBe(404);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${editor.id}`).set(authed(owner.token))).status).toBe(404);
    });

    it('the owner deletes the trip; its travellers and invitations go with it, the accounts stay', async () => {
      expect((await request(app).delete(`/api/v1/trips/${tripId}`).set(authed(owner.token))).status).toBe(204);
      expect(await count('SELECT count(*) AS n FROM trip_members WHERE trip_id = $1', [tripId])).toBe(0);
      expect(await count('SELECT count(*) AS n FROM trip_invites WHERE trip_id = $1', [tripId])).toBe(0);
      expect(await count('SELECT count(*) AS n FROM users')).toBe(4);
    });
  });

  describe('shared capacity and roles across invitation channels', () => {
    let id: string;
    const email = 'viewer.sharing@example.test';
    const respond = (invitation: string, as = viewer) =>
      request(app).post(`/api/v1/users/me/invitations/${invitation}/accept`).set(authed(as.token));
    const sendMail = (role: 'EDITOR' | 'VIEWER') =>
      request(app).post(`/api/v1/trips/${id}/invitations`).set(authed(owner.token)).send({ email, role });
    async function link(role: 'editor' | 'viewer') {
      const res = await request(app).post(`/api/v1/trips/${id}/invite-links`).set(authed(owner.token)).send({ role });
      expect(res.status).toBe(201);
      tokens.push(res.body.data.token);
      return res.body.data.token as string;
    }
    async function reserve(n: number) {
      await client.query(
        `INSERT INTO trip_invitations (trip_id, email, role, invited_by)
         SELECT $1, 'reserved' || i || '@example.test', 'VIEWER', $2 FROM generate_series(1, $3::int) i`,
        [id, owner.id, n],
      );
    }
    async function roleOf(as: Account) {
      const res = await request(app).get(`/api/v1/trips/${id}`).set(authed(as.token));
      expect(res.status).toBe(200);
      return res.body.data.role;
    }
    beforeEach(async () => {
      const res = await request(app).post('/api/v1/trips').set(authed(owner.token))
        .send({ name: 'Mixed invitations', startDate: '2027-05-06', endDate: '2027-05-12', cityIds: ['rome'] });
      expect(res.status).toBe(201);
      id = res.body.data.id;
    });

    // Hold only the first link row. Its acceptance must acquire the trip lock before
    // blocking here. Observe both edges in PostgreSQL before releasing the link.
    async function waitForBlocker(blocker: number, query: string): Promise<number> {
      const deadline = Date.now() + 3000;
      do {
        const { rows } = await client.query<{ pid: number }>(
          `SELECT pid FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'
             AND $1 = ANY(pg_blocking_pids(pid)) AND query ILIKE $2`,
          [blocker, query],
        );
        if (rows[0]) return rows[0].pid;
      } while (Date.now() < deadline);
      throw new Error(`No PostgreSQL lock wait on ${query} blocked by PID ${blocker}`);
    }

    async function race(first: string, as: Account, second: () => request.Test, tripQuery: string) {
      const gate = new pg.Client({ connectionString });
      await gate.connect();
      const attempts: Promise<number>[] = [];
      try {
        await gate.query('BEGIN');
        const { rows } = await gate.query<{ pid: number }>(
          'SELECT pg_backend_pid() AS pid FROM trip_invites WHERE token_hash = $1 FOR UPDATE', [sha256(first)],
        );
        attempts.push(accept(first, as).then((res) => res.status));
        const holder = await waitForBlocker(rows[0]!.pid, '%FROM trip_invites%FOR UPDATE%');
        attempts.push(second().then((res) => res.status));
        const waiter = await waitForBlocker(holder, tripQuery);
        expect(waiter).not.toBe(holder);
      } finally {
        await gate.query('ROLLBACK');
        await gate.end();
        await Promise.allSettled(attempts);
      }
      return Promise.all(attempts);
    }

    it('rejects legacy pending email and link attempts without changing owner, editor or viewer roles', async () => {
      expect((await accept(await link('editor'), editor)).status).toBe(200);
      expect((await accept(await link('viewer'), viewer)).status).toBe(200);
      for (const [account, role] of [[owner, 'OWNER'], [editor, 'EDITOR'], [viewer, 'VIEWER']] as const) {
        const other = role === 'EDITOR' ? 'VIEWER' : 'EDITOR';
        const pending = await client.query(
          `INSERT INTO trip_invitations (trip_id, email, role, invited_by)
           SELECT $1, email, $2::trip_role, $3 FROM users WHERE id = $4 RETURNING id`,
          [id, other, owner.id, account.id],
        );
        expect((await respond(pending.rows[0].id, account)).status).toBe(409);
        const token = await link(other === 'EDITOR' ? 'editor' : 'viewer');
        expect((await accept(token, account)).status).toBe(409);
        expect((await preview(token)).status).toBe(200);
        expect(await roleOf(account)).toBe(role);
        if (account !== owner) {
          expect((await accept(token, outsider)).status).toBe(200);
          expect(await roleOf(outsider)).toBe(other);
          expect((await request(app).post(`/api/v1/trips/${id}/leave`).set(authed(outsider.token))).status).toBe(204);
          expect((await request(app).delete(`/api/v1/trips/${id}/members/${account.id}`).set(authed(owner.token))).status).toBe(204);
          expect((await respond(pending.rows[0].id, account)).status).toBe(404);
          expect((await accept(token, account)).status).toBe(410);
        }
      }
      expect(await count("SELECT count(*) n FROM trip_invitations WHERE trip_id=$1 AND status='REVOKED'", [id])).toBe(3);
    });

    it('counts legacy duplicates once and revokes unattempted emails on removal', async () => {
      expect((await accept(await link('viewer'), viewer)).status).toBe(200);
      const { rows } = await client.query(
        `INSERT INTO trip_invitations (trip_id, email, role, invited_by)
         VALUES ($1, $2, 'EDITOR', $3) RETURNING id`, [id, email, owner.id],
      );
      await reserve(18);
      expect((await accept(await link('editor'), editor)).status).toBe(200);
      expect((await accept(await link('viewer'), outsider)).status).toBe(409);
      expect((await request(app).delete(`/api/v1/trips/${id}/members/${viewer.id}`).set(authed(owner.token))).status).toBe(204);
      expect((await respond(rows[0].id)).status).toBe(404);
    });

    it('uses the matching email reservation at capacity and invalidates it even after removal', async () => {
      await reserve(19);
      const mail = await sendMail('EDITOR');
      expect(mail.status).toBe(201);
      const token = await link('viewer');
      expect((await accept(token, outsider)).status).toBe(409);
      expect((await accept(token, viewer)).status).toBe(200);
      expect((await respond(mail.body.data.id)).status).toBe(404);
      expect(await roleOf(viewer)).toBe('VIEWER');
      expect((await request(app).delete(`/api/v1/trips/${id}/members/${viewer.id}`).set(authed(owner.token))).status).toBe(204);
      expect((await respond(mail.body.data.id)).status).toBe(404);
    });

    it('accepts a reserved email once at capacity and leaves a conflicting link pending', async () => {
      const token = await link('viewer');
      await reserve(19);
      const mail = await sendMail('EDITOR');
      const results = await Promise.all([respond(mail.body.data.id), respond(mail.body.data.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
      expect((await accept(token, outsider)).status).toBe(409);
      expect((await preview(token)).status).toBe(200);
      expect((await accept(token, viewer)).status).toBe(409);
      expect((await preview(token)).status).toBe(200);
      expect(await roleOf(viewer)).toBe('EDITOR');
    });

    it('serializes competing email and link acceptance for the same traveller', async () => {
      const mail = await sendMail('EDITOR');
      const token = await link('viewer');
      expect(await race(token, viewer, () => respond(mail.body.data.id), '%JOIN trips t%FOR UPDATE OF t%')).toEqual([200, 404]);
      expect(await roleOf(viewer)).toBe('VIEWER');
      expect(await count("SELECT count(*) n FROM trip_invitations WHERE id=$1 AND status='REVOKED'", [mail.body.data.id])).toBe(1);
      expect(await count('SELECT count(*) n FROM trip_invites WHERE trip_id=$1 AND accepted_by=$2', [id, viewer.id])).toBe(1);
      expect(await count('SELECT count(*) n FROM trip_members WHERE trip_id=$1', [id])).toBe(1);
    });

    it('allows only one of two independent links to take the final seat', async () => {
      await reserve(19);
      const first = await link('editor');
      const second = await link('viewer');
      expect(await race(first, editor, () => accept(second, viewer), '%FROM trips%FOR UPDATE%')).toEqual([200, 409]);
      expect(await roleOf(editor)).toBe('EDITOR');
      expect((await preview(second)).status).toBe(200);
      expect(await count("SELECT count(*) n FROM trip_invitations WHERE trip_id=$1 AND status='PENDING'", [id])).toBe(19);
      expect(await count('SELECT count(*) n FROM trip_members WHERE trip_id=$1', [id])).toBe(1);
      expect(await count('SELECT count(*) n FROM trip_invites WHERE trip_id=$1 AND accepted_at IS NOT NULL', [id])).toBe(1);
    });
  });

  it('never wrote an invitation token to the console', () => {
    expect(tokens.length).toBeGreaterThan(20);
    const output = logged.join('\n');
    for (const token of tokens) expect(output).not.toContain(token);
  });
});

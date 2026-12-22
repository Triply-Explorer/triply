/**
 * Opt-in HTTP integration suite (npm run test:db, local disposable DB only) for the
 * day-by-day itinerary, stop photos, members and invitations, share links, PDF export and
 * account deletion. Seeds the 12 featured cities and removes every row it created afterwards.
 */
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000000';

async function register(email: string, displayName = 'Traveller'): Promise<string> {
  const res = await request(app).post('/api/v1/auth/register').set(BROWSER).send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return res.body.data.accessToken;
}

const authed = (token: string) => ({ Authorization: `Bearer ${token}` });
const count = async (sql: string, params: unknown[] = []) => Number((await client.query<{ n: string }>(sql, params)).rows[0]!.n);
const userIdOf = async (email: string) =>
  (await client.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id;

/** A real PNG (solid colour), so the PDF can embed it. */
function png(width: number, height: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** Starts like a JPEG: enough for the upload check (the PDF skips images it cannot read). */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

/** supertest: collect a binary body as a Buffer. */
const binary = (res: request.Response, callback: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

async function cleanUp(): Promise<void> {
  await client.query('DELETE FROM trip_share_links');
  await client.query('DELETE FROM trip_invitations');
  await client.query('DELETE FROM trip_members');
  await client.query('DELETE FROM trip_stop_photos');
  await client.query('DELETE FROM trip_stops');
  await client.query('DELETE FROM trip_destinations');
  await client.query('DELETE FROM trips');
  await client.query('DELETE FROM favorites');
  await client.query('DELETE FROM users');
  await client.query('DELETE FROM cities');
  await client.query('DELETE FROM countries');
}

describe('itinerary, photos, collaboration and sharing against PostgreSQL', () => {
  let alice: string;
  let bob: string;
  let carol: string;
  let tripId: string;
  let romeLink: string;
  let parisLink: string;

  const createTrip = async (token: string, body: object) => {
    const res = await request(app).post('/api/v1/trips').set(authed(token)).send(body);
    expect(res.status).toBe(201);
    return res.body.data;
  };
  const getTrip = async (token: string, id = tripId) => request(app).get(`/api/v1/trips/${id}`).set(authed(token));
  const addStop = (token: string, body: object, id = tripId) =>
    request(app).post(`/api/v1/trips/${id}/stops`).set(authed(token)).send(body);

  beforeAll(async () => {
    await client.connect();
    const { rows } = await client.query<{ n: string }>(
      'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM cities) + (SELECT count(*) FROM trips) AS n',
    );
    if (Number(rows[0]!.n) !== 0) throw new Error('The test database is not empty; use a fresh disposable database.');
    await applyCatalogSeed(client, seed);
    alice = await register('alice.plan@example.com', 'Alice');
    bob = await register('bob.plan@example.com', 'Bob');
    carol = await register('carol.plan@example.com', 'Carol');
    const trip = await createTrip(alice, { name: 'Rome & Paris', startDate: '2027-06-01', endDate: '2027-06-03', cityIds: ['rome', 'paris'] });
    tripId = trip.id;
    romeLink = trip.destinations[0].id;
    parisLink = trip.destinations[1].id;
  });

  afterAll(async () => {
    await cleanUp();
    await client.end();
    await (await testPrisma).$disconnect();
  });

  describe('day-by-day itinerary', () => {
    it('returns one empty day per date and the owner role', async () => {
      const res = await getTrip(alice);
      expect(res.status).toBe(200);
      expect(res.body.data.role).toBe('OWNER');
      expect(res.body.data.owner).toEqual({ displayName: 'Alice' });
      expect(res.body.data.days).toEqual([
        { dayNumber: 1, date: '2027-06-01', stops: [] },
        { dayNumber: 2, date: '2027-06-02', stops: [] },
        { dayNumber: 3, date: '2027-06-03', stops: [] },
      ]);
    });

    it('adds stops at the end of their day, with notes, time, city and coordinates', async () => {
      const colosseum = await addStop(alice, {
        dayNumber: 1,
        name: '  Colosseum ',
        note: 'Book tickets online.\nGo early!',
        startTime: '09:30',
        destinationId: romeLink,
        latitude: 41.8902,
        longitude: 12.4922,
        address: 'Piazza del Colosseo',
      });
      expect(colosseum.status).toBe(201);
      expect(colosseum.body.data).toMatchObject({
        dayNumber: 1,
        position: 0,
        name: 'Colosseum',
        note: 'Book tickets online.\nGo early!',
        startTime: '09:30',
        destinationId: romeLink,
        latitude: 41.8902,
        longitude: 12.4922,
        photos: [],
      });
      expect((await addStop(alice, { dayNumber: 1, name: 'Trevi Fountain', note: '' })).body.data).toMatchObject({ position: 1, note: null });
      expect((await addStop(alice, { dayNumber: 1, name: 'Pantheon' })).body.data.position).toBe(2);
      expect((await addStop(alice, { dayNumber: 3, name: 'Louvre', destinationId: parisLink })).body.data.position).toBe(0);
      const trip = (await getTrip(alice)).body.data;
      expect(trip.days[0].stops.map((s: { name: string }) => s.name)).toEqual(['Colosseum', 'Trevi Fountain', 'Pantheon']);
      expect(trip.days[2].stops.map((s: { name: string }) => s.name)).toEqual(['Louvre']);
    });

    it.each([
      ['a day after the trip', { dayNumber: 4, name: 'Too late' }, 'dayNumber'],
      ['day 0', { dayNumber: 0, name: 'Too early' }, 'dayNumber'],
      ['a blank name', { dayNumber: 1, name: '   ' }, 'name'],
      ['a bad time', { dayNumber: 1, name: 'Lunch', startTime: '25:00' }, 'startTime'],
      ['only a latitude', { dayNumber: 1, name: 'Somewhere', latitude: 41 }, 'longitude'],
      ['a city of another trip', { dayNumber: 1, name: 'Elsewhere', destinationId: UNKNOWN_UUID }, 'destinationId'],
      ['an unknown field', { dayNumber: 1, name: 'Extra', tripId: UNKNOWN_UUID }, '(root)'],
    ])('rejects %s with 400 and writes nothing', async (_label, body, field) => {
      const before = await count('SELECT count(*) AS n FROM trip_stops');
      const res = await addStop(alice, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(field);
      expect(await count('SELECT count(*) AS n FROM trip_stops')).toBe(before);
    });

    it('reorders a day and refuses a list that is not exactly the day’s stops', async () => {
      const day = (await getTrip(alice)).body.data.days[0].stops.map((s: { id: string }) => s.id);
      const reversed = [...day].reverse();
      const res = await request(app).put(`/api/v1/trips/${tripId}/days/1/order`).set(authed(alice)).send({ stopIds: reversed });
      expect(res.status).toBe(200);
      expect(res.body.data.stops.map((s: { id: string }) => s.id)).toEqual(reversed);
      expect(res.body.data.stops.map((s: { position: number }) => s.position)).toEqual([0, 1, 2]);
      for (const stopIds of [reversed.slice(1), [...reversed, UNKNOWN_UUID], [reversed[0], reversed[0], reversed[1]]]) {
        const bad = await request(app).put(`/api/v1/trips/${tripId}/days/1/order`).set(authed(alice)).send({ stopIds });
        expect(bad.status).toBe(400);
      }
      const unknownDay = await request(app).put(`/api/v1/trips/${tripId}/days/9/order`).set(authed(alice)).send({ stopIds: [] });
      expect(unknownDay.status).toBe(400);
    });

    it('moves a stop to the end of another day and closes the gap', async () => {
      const first = (await getTrip(alice)).body.data.days[0].stops[0];
      const res = await request(app).patch(`/api/v1/trips/${tripId}/stops/${first.id}`).set(authed(alice)).send({ dayNumber: 2, note: null });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ dayNumber: 2, position: 0, note: null });
      const days = (await getTrip(alice)).body.data.days;
      expect(days[0].stops.map((s: { position: number }) => s.position)).toEqual([0, 1]);
      expect(days[1].stops.map((s: { id: string }) => s.id)).toEqual([first.id]);
    });

    it('edits and deletes stops, and 404s a stop of another trip', async () => {
      const other = await createTrip(bob, { name: 'Bob trip', startDate: '2027-06-01', endDate: '2027-06-01' });
      const bobStop = (await addStop(bob, { dayNumber: 1, name: 'Bob stop' }, other.id)).body.data;
      expect((await request(app).patch(`/api/v1/trips/${tripId}/stops/${bobStop.id}`).set(authed(alice)).send({ name: 'x' })).status).toBe(404);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/stops/${bobStop.id}`).set(authed(alice))).status).toBe(404);
      const temp = (await addStop(alice, { dayNumber: 2, name: 'Temp' })).body.data;
      const renamed = await request(app).patch(`/api/v1/trips/${tripId}/stops/${temp.id}`).set(authed(alice)).send({ name: 'Gelato', startTime: '16:00' });
      expect(renamed.body.data).toMatchObject({ name: 'Gelato', startTime: '16:00', position: 1 });
      expect((await request(app).delete(`/api/v1/trips/${tripId}/stops/${temp.id}`).set(authed(alice))).status).toBe(204);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/stops/${temp.id}`).set(authed(alice))).status).toBe(404);
    });

    it('refuses to shorten the trip below a day with stops, but allows moving the dates', async () => {
      const shorten = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ endDate: '2027-06-02' });
      expect(shorten.status).toBe(409);
      expect(shorten.body.code).toBe('CONFLICT');
      const moved = await request(app).put(`/api/v1/trips/${tripId}`).set(authed(alice)).send({ startDate: '2027-07-01', endDate: '2027-07-03' });
      expect(moved.status).toBe(200);
      const days = (await getTrip(alice)).body.data.days;
      expect(days.map((d: { date: string }) => d.date)).toEqual(['2027-07-01', '2027-07-02', '2027-07-03']);
      expect(days[2].stops[0].name).toBe('Louvre');
    });

    it('reorders the cities and keeps a removed city’s stops without a city', async () => {
      const res = await request(app).put(`/api/v1/trips/${tripId}/destinations/order`).set(authed(alice)).send({ destinationIds: [parisLink, romeLink] });
      expect(res.status).toBe(200);
      expect(res.body.data.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['paris', 'rome']);
      expect((await request(app).put(`/api/v1/trips/${tripId}/destinations/order`).set(authed(alice)).send({ destinationIds: [parisLink] })).status).toBe(400);
      const added = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'london' });
      const trip = (await getTrip(alice)).body.data;
      expect(trip.destinations.map((d: { cityId: string }) => d.cityId)).toEqual(['paris', 'rome', 'london']);
      await request(app).delete(`/api/v1/trips/${tripId}/destinations/${parisLink}`).set(authed(alice));
      const louvre = (await getTrip(alice)).body.data.days[2].stops[0];
      expect(louvre).toMatchObject({ name: 'Louvre', destinationId: null });
      await request(app).delete(`/api/v1/trips/${tripId}/destinations/${added.body.data.id}`).set(authed(alice));
      const back = await request(app).post(`/api/v1/trips/${tripId}/destinations`).set(authed(alice)).send({ cityId: 'paris' });
      parisLink = back.body.data.id;
    });
  });

  describe('stop photos', () => {
    let stopId: string;
    let photoId: string;

    beforeAll(async () => {
      stopId = (await getTrip(alice)).body.data.days[0].stops[0].id;
    });

    it('stores a PNG and serves it back byte for byte', async () => {
      const image = png(40, 30, [242, 107, 58]);
      const res = await request(app)
        .post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`)
        .set(authed(alice))
        .set('Content-Type', 'image/png')
        .send(image);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ contentType: 'image/png', byteSize: image.length });
      photoId = res.body.data.id;
      const file = await request(app).get(`/api/v1/trips/${tripId}/stops/${stopId}/photos/${photoId}`).set(authed(alice)).buffer(true).parse(binary);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('image/png');
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(file.body as Buffer, image)).toBe(0);
      const stop = (await getTrip(alice)).body.data.days[0].stops[0];
      expect(stop.photos).toEqual([res.body.data]);
    });

    it('decides the type by the file, not by the header', async () => {
      const disguised = await request(app)
        .post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`)
        .set(authed(alice))
        .set('Content-Type', 'image/jpeg')
        .send(Buffer.from('<html><script>alert(1)</script></html>'));
      expect(disguised.status).toBe(415);
      const relabelled = await request(app)
        .post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`)
        .set(authed(alice))
        .set('Content-Type', 'image/webp')
        .send(JPEG);
      expect(relabelled.status).toBe(201);
      expect(relabelled.body.data.contentType).toBe('image/jpeg');
      const svg = await request(app)
        .post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`)
        .set(authed(alice))
        .set('Content-Type', 'image/svg+xml')
        .send('<svg/>');
      expect(svg.status).toBe(415);
    });

    it('refuses images over 3 MB and a seventh photo', async () => {
      const big = Buffer.concat([JPEG, Buffer.alloc(3 * 1024 * 1024)]);
      const tooBig = await request(app).post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`).set(authed(alice)).set('Content-Type', 'image/jpeg').send(big);
      expect(tooBig.status).toBe(413);
      for (let i = 0; i < 4; i += 1) {
        const ok = await request(app).post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`).set(authed(alice)).set('Content-Type', 'image/jpeg').send(JPEG);
        expect(ok.status).toBe(201);
      }
      const seventh = await request(app).post(`/api/v1/trips/${tripId}/stops/${stopId}/photos`).set(authed(alice)).set('Content-Type', 'image/jpeg').send(JPEG);
      expect(seventh.status).toBe(409);
      const photos = (await getTrip(alice)).body.data.days[0].stops[0].photos;
      for (const photo of photos.slice(2)) {
        expect((await request(app).delete(`/api/v1/trips/${tripId}/stops/${stopId}/photos/${photo.id}`).set(authed(alice))).status).toBe(204);
      }
      expect(await count('SELECT count(*) AS n FROM trip_stop_photos')).toBe(2);
    });

    it('hides photos from other users', async () => {
      const res = await request(app).get(`/api/v1/trips/${tripId}/stops/${stopId}/photos/${photoId}`).set(authed(bob));
      expect(res.status).toBe(404);
    });
  });

  describe('members and invitations', () => {
    let invitationId: string;

    it('lets only the owner invite, and refuses duplicates and the owner’s own e-mail', async () => {
      const res = await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: ' Bob.Plan@Example.com ', role: 'EDITOR' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ email: 'bob.plan@example.com', role: 'EDITOR' });
      invitationId = res.body.data.id;
      expect((await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'bob.plan@example.com', role: 'VIEWER' })).status).toBe(409);
      expect((await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'alice.plan@example.com', role: 'VIEWER' })).status).toBe(409);
      expect((await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'x@example.com', role: 'OWNER' })).status).toBe(400);
      expect((await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(bob)).send({ email: 'carol.plan@example.com', role: 'VIEWER' })).status).toBe(404);
    });

    it('shows the invitation only to the invited e-mail, who accepts it', async () => {
      expect((await request(app).get('/api/v1/users/me/invitations').set(authed(carol))).body.data).toEqual([]);
      const mine = await request(app).get('/api/v1/users/me/invitations').set(authed(bob));
      expect(mine.body.data).toEqual([
        expect.objectContaining({ id: invitationId, role: 'EDITOR', invitedBy: { displayName: 'Alice' }, trip: expect.objectContaining({ id: tripId, name: 'Rome & Paris', cities: ['rome', 'paris'].map((slug) => (slug === 'rome' ? 'Rome' : 'Paris')) }) }),
      ]);
      expect((await request(app).post(`/api/v1/users/me/invitations/${invitationId}/accept`).set(authed(carol))).status).toBe(404);
      const accepted = await request(app).post(`/api/v1/users/me/invitations/${invitationId}/accept`).set(authed(bob));
      expect(accepted.status).toBe(200);
      expect(accepted.body.data).toEqual({ tripId });
      expect((await request(app).post(`/api/v1/users/me/invitations/${invitationId}/accept`).set(authed(bob))).status).toBe(404);
      const list = await request(app).get('/api/v1/trips').set(authed(bob));
      const shared = list.body.data.find((t: { id: string }) => t.id === tripId);
      expect(shared).toMatchObject({ role: 'EDITOR', owner: { displayName: 'Alice' } });
    });

    it('lets an editor plan but not delete the trip or manage people', async () => {
      const stop = await addStop(bob, { dayNumber: 2, name: 'Bob’s pizza place' });
      expect(stop.status).toBe(201);
      expect((await request(app).put(`/api/v1/trips/${tripId}`).set(authed(bob)).send({ name: 'Rome, Paris & pizza' })).status).toBe(200);
      const forbidden = [
        request(app).delete(`/api/v1/trips/${tripId}`).set(authed(bob)),
        request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(bob)).send({ email: 'carol.plan@example.com', role: 'VIEWER' }),
        request(app).post(`/api/v1/trips/${tripId}/share-link`).set(authed(bob)),
        request(app).get(`/api/v1/trips/${tripId}/share-link`).set(authed(bob)),
      ];
      for (const res of await Promise.all(forbidden)) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
    });

    it('shows e-mails to the owner only', async () => {
      const owner = await request(app).get(`/api/v1/trips/${tripId}/members`).set(authed(alice));
      expect(owner.body.data.owner).toMatchObject({ displayName: 'Alice', email: 'alice.plan@example.com' });
      expect(owner.body.data.members).toEqual([expect.objectContaining({ displayName: 'Bob', role: 'EDITOR', email: 'bob.plan@example.com' })]);
      const member = await request(app).get(`/api/v1/trips/${tripId}/members`).set(authed(bob));
      expect(member.body.data.owner).toEqual({ userId: expect.any(String), displayName: 'Alice' });
      expect(member.body.data.members[0].email).toBeUndefined();
      expect(member.body.data.invitations).toEqual([]);
    });

    it('makes a viewer read-only', async () => {
      const bobId = await userIdOf('bob.plan@example.com');
      expect((await request(app).patch(`/api/v1/trips/${tripId}/members/${bobId}`).set(authed(alice)).send({ role: 'VIEWER' })).status).toBe(204);
      expect((await getTrip(bob)).body.data.role).toBe('VIEWER');
      const res = await addStop(bob, { dayNumber: 1, name: 'Not allowed' });
      expect(res.status).toBe(403);
      const photo = (await getTrip(bob)).body.data.days[0].stops[0].photos[0];
      const stopId = (await getTrip(bob)).body.data.days[0].stops[0].id;
      expect((await request(app).get(`/api/v1/trips/${tripId}/stops/${stopId}/photos/${photo.id}`).set(authed(bob))).status).toBe(200);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/stops/${stopId}/photos/${photo.id}`).set(authed(bob))).status).toBe(403);
    });

    it('declines and revokes invitations', async () => {
      const toCarol = await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'carol.plan@example.com', role: 'VIEWER' });
      expect((await request(app).post(`/api/v1/users/me/invitations/${toCarol.body.data.id}/decline`).set(authed(carol))).status).toBe(200);
      expect((await getTrip(carol)).status).toBe(404);
      const again = await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'carol.plan@example.com', role: 'VIEWER' });
      expect(again.status).toBe(201);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/invitations/${again.body.data.id}`).set(authed(alice))).status).toBe(204);
      expect((await request(app).get('/api/v1/users/me/invitations').set(authed(carol))).body.data).toEqual([]);
      expect((await request(app).post(`/api/v1/users/me/invitations/${again.body.data.id}/accept`).set(authed(carol))).status).toBe(404);
    });

    it('lets a member leave but not remove others', async () => {
      const dave = await register('dave.plan@example.com', 'Dave');
      const inv = await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'dave.plan@example.com', role: 'VIEWER' });
      await request(app).post(`/api/v1/users/me/invitations/${inv.body.data.id}/accept`).set(authed(dave));
      const bobId = await userIdOf('bob.plan@example.com');
      const daveId = await userIdOf('dave.plan@example.com');
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${bobId}`).set(authed(dave))).status).toBe(403);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/members/${daveId}`).set(authed(dave))).status).toBe(204);
      expect((await getTrip(dave)).status).toBe(404);
    });
  });

  describe('share link and PDF', () => {
    let token: string;

    it('creates a link that shows the trip read-only, without people or e-mails', async () => {
      expect((await request(app).get(`/api/v1/trips/${tripId}/share-link`).set(authed(alice))).body.data).toEqual({ active: false, createdAt: null });
      const res = await request(app).post(`/api/v1/trips/${tripId}/share-link`).set(authed(alice));
      expect(res.status).toBe(201);
      token = res.body.data.token;
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(await count('SELECT count(*) AS n FROM trip_share_links WHERE token_hash = $1', [token])).toBe(0);
      const shared = await request(app).get(`/api/v1/shared/${token}`);
      expect(shared.status).toBe(200);
      expect(shared.headers['cache-control']).toBe('no-store');
      expect(shared.body.data).toMatchObject({ name: 'Rome, Paris & pizza', owner: { displayName: 'Alice' } });
      expect(shared.body.data.days).toHaveLength(3);
      const text = JSON.stringify(shared.body.data);
      expect(text).not.toMatch(/@example\.com|userId|"role"/);
      const photo = shared.body.data.days[0].stops[0].photos[0];
      const file = await request(app).get(`/api/v1/shared/${token}/photos/${photo.id}`);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('image/png');
    });

    it('renders the PDF for members and for the link', async () => {
      for (const res of [
        await request(app).get(`/api/v1/trips/${tripId}/pdf`).set(authed(bob)).buffer(true).parse(binary),
        await request(app).get(`/api/v1/shared/${token}/pdf`).buffer(true).parse(binary),
      ]) {
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition']).toBe(
          `attachment; filename="Triply-Rome-Paris-Pizza-Itinerary.pdf"; filename*=UTF-8''Triply-Rome-Paris-Pizza-Itinerary.pdf`,
        );
        const pdf = res.body as Buffer;
        expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        expect(pdf.length).toBeGreaterThan(5000);
      }
      expect((await request(app).get(`/api/v1/trips/${tripId}/pdf`).set(authed(carol))).status).toBe(404);
    });

    it('stops the old link when a new one is made, and when it is turned off', async () => {
      const second = await request(app).post(`/api/v1/trips/${tripId}/share-link`).set(authed(alice));
      expect((await request(app).get(`/api/v1/shared/${token}`)).status).toBe(404);
      expect((await request(app).get(`/api/v1/shared/${second.body.data.token}`)).status).toBe(200);
      expect((await request(app).delete(`/api/v1/trips/${tripId}/share-link`).set(authed(alice))).status).toBe(204);
      expect((await request(app).get(`/api/v1/shared/${second.body.data.token}`)).status).toBe(404);
      expect((await request(app).get(`/api/v1/shared/${second.body.data.token}/pdf`)).status).toBe(404);
      expect((await request(app).get('/api/v1/shared/not-a-token')).status).toBe(404);
      expect(await count('SELECT count(*) AS n FROM trip_share_links WHERE revoked_at IS NULL')).toBe(0);
    });
  });

  describe('deleting the account', () => {
    it('needs the right password', async () => {
      const res = await request(app).delete('/api/v1/users/me').set(authed(bob)).send({ password: 'wrong password!' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ field: 'password', message: 'Password is incorrect' }]);
      expect((await request(app).delete('/api/v1/users/me').send({ password: PASSWORD })).status).toBe(401);
    });

    it('removes a member’s account and membership but keeps their contributions', async () => {
      const bobId = await userIdOf('bob.plan@example.com');
      const res = await request(app).delete('/api/v1/users/me').set(authed(bob)).send({ password: PASSWORD });
      expect(res.status).toBe(204);
      expect(res.headers['set-cookie']?.[0]).toMatch(/^triply_refresh=;/);
      expect(await count('SELECT count(*) AS n FROM users WHERE id = $1', [bobId])).toBe(0);
      expect(await count('SELECT count(*) AS n FROM trip_members WHERE user_id = $1', [bobId])).toBe(0);
      expect(await count(`SELECT count(*) AS n FROM trip_stops WHERE name = 'Bob’s pizza place'`)).toBe(1);
      expect((await request(app).get('/api/v1/trips').set(authed(bob))).status).toBe(401);
    });

    it('deletes the owner’s trips with stops, photos, invitations and links, and declines invitations to them', async () => {
      const inv = await request(app).post(`/api/v1/trips/${tripId}/invitations`).set(authed(alice)).send({ email: 'carol.plan@example.com', role: 'VIEWER' });
      expect(inv.status).toBe(201);
      const carolTrip = await createTrip(carol, { name: 'Carol trip', startDate: '2027-08-01', endDate: '2027-08-02' });
      const toAlice = await request(app).post(`/api/v1/trips/${carolTrip.id}/invitations`).set(authed(carol)).send({ email: 'alice.plan@example.com', role: 'VIEWER' });
      await request(app).post(`/api/v1/trips/${tripId}/share-link`).set(authed(alice));
      const res = await request(app).delete('/api/v1/users/me').set(authed(alice)).send({ password: PASSWORD });
      expect(res.status).toBe(204);
      for (const table of ['trips', 'trip_stops', 'trip_stop_photos', 'trip_share_links', 'trip_destinations']) {
        expect(await count(`SELECT count(*) AS n FROM ${table} WHERE trip_id = $1`.replace('trip_id', table === 'trips' ? 'id' : 'trip_id'), [tripId])).toBe(0);
      }
      expect(await count('SELECT count(*) AS n FROM trip_invitations WHERE trip_id = $1', [tripId])).toBe(0);
      const declined = await client.query<{ status: string }>('SELECT status::text FROM trip_invitations WHERE id = $1', [toAlice.body.data.id]);
      expect(declined.rows[0]!.status).toBe('DECLINED');
    });
  });

  it('enforces the CHECK constraints even without the API', async () => {
    const carolTrip = (await request(app).get('/api/v1/trips').set(authed(carol))).body.data[0];
    const insertStop = (day: number, name: string, extra = '') =>
      client.query(`INSERT INTO trip_stops (trip_id, day_number, name${extra ? ', start_time' : ''}) VALUES ($1, $2, $3${extra ? ', $4' : ''})`, extra ? [carolTrip.id, day, name, extra] : [carolTrip.id, day, name]);
    await expect(insertStop(0, 'Zero')).rejects.toThrow(/trip_stops_day_number_range/);
    await expect(insertStop(1, '  ')).rejects.toThrow(/trip_stops_name_valid/);
    await expect(insertStop(1, 'Late', '24:00')).rejects.toThrow(/trip_stops_start_time_format/);
    await expect(
      client.query(`INSERT INTO trip_share_links (trip_id, token_hash) VALUES ($1, 'plain-token')`, [carolTrip.id]),
    ).rejects.toThrow(/trip_share_links_token_hash_format/);
    await expect(
      client.query(`INSERT INTO trip_invitations (trip_id, email, role, invited_by) SELECT $1, 'Upper@Example.com', 'VIEWER', user_id FROM trips WHERE id = $1`, [carolTrip.id]),
    ).rejects.toThrow(/trip_invitations_email_valid/);
  });
});

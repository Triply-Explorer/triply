import { describe, expect, it } from 'vitest';
import { pdfDayColor, projectInto, renderTripPdf, routePoints } from '../src/services/tripPdf.service.js';
import type { SharedTrip } from '../src/types/collaboration.js';
import type { TripStop } from '../src/types/trip.js';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const stop = (id: string, dayNumber: number, position: number, coords: [number, number] | null, note: string | null = null): TripStop => ({
  id,
  dayNumber,
  position,
  name: `Stop ${id}`,
  note,
  startTime: '09:30',
  address: coords === null ? null : 'Somewhere 1, İzmir',
  latitude: coords?.[0] ?? null,
  longitude: coords?.[1] ?? null,
  destinationId: 'link-1',
  photos: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const trip: SharedTrip = {
  name: 'Ege Turu: İzmir & Çeşme',
  startDate: '2027-05-01',
  endDate: '2027-05-03',
  coverImageUrl: null,
  owner: { displayName: 'Ayşe' },
  destinations: [
    {
      id: 'link-1',
      cityId: 'izmir',
      name: 'İzmir',
      country: 'Türkiye',
      countryCode: 'TR',
      continent: 'Asia',
      latitude: 38.42,
      longitude: 27.14,
      imageUrl: null,
      addedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  days: [
    {
      dayNumber: 1,
      date: '2027-05-01',
      stops: [stop('a', 1, 0, [38.419, 27.128], 'Clock tower.\nSuggested by Triply AI'), stop('b', 1, 1, [38.43, 27.14]), stop('c', 1, 2, null)],
    },
    { dayNumber: 2, date: '2027-05-02', stops: [stop('d', 2, 0, [38.32, 26.3])] },
    { dayNumber: 3, date: '2027-05-03', stops: [] },
  ],
};

const noPhotos = () => Promise.resolve(undefined);
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('trip PDF', () => {
  it('renders a cover, the overview and the days without a cover photo', async () => {
    const pdf = await renderTripPdf(trip, noPhotos);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(2);
  });

  it('embeds a cover photo, and still renders when the photo is unreadable', async () => {
    const withPhoto = await renderTripPdf(trip, noPhotos, { cover: { data: PNG_1PX, credit: 'Photo by A on Unsplash' } });
    const plain = await renderTripPdf(trip, noPhotos);
    expect(withPhoto.toString('latin1')).toContain('/Subtype /Image');
    expect(plain.toString('latin1')).not.toContain('/Subtype /Image');
    expect(pageCount(withPhoto)).toBe(pageCount(plain));

    const broken = await renderTripPdf(trip, noPhotos, { cover: { data: Buffer.from('not an image'), credit: 'x' } });
    expect(broken.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('renders a trip with no located stops and no destinations', async () => {
    const empty: SharedTrip = { ...trip, destinations: [], days: [{ dayNumber: 1, date: '2027-05-01', stops: [stop('x', 1, 0, null)] }] };
    const pdf = await renderTripPdf(empty, noPhotos);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('lists located stops per day in visit order', () => {
    expect(routePoints(trip).map((point) => [point.dayNumber, point.order])).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
    ]);
  });

  it('projects every point inside the frame and centres a single place', () => {
    const box = { x: 50, y: 100, width: 400, height: 200, padding: 20 };
    const points = routePoints(trip);
    const project = projectInto(points, box);
    for (const point of points) {
      const [x, y] = project(point);
      expect(x).toBeGreaterThanOrEqual(box.x + box.padding - 1e-6);
      expect(x).toBeLessThanOrEqual(box.x + box.width - box.padding + 1e-6);
      expect(y).toBeGreaterThanOrEqual(box.y + box.padding - 1e-6);
      expect(y).toBeLessThanOrEqual(box.y + box.height - box.padding + 1e-6);
    }
    const single = projectInto([{ latitude: 41, longitude: 29 }], box);
    expect(single({ latitude: 41, longitude: 29 })).toEqual([250, 200]);
  });

  it('cycles day colours like the app map', () => {
    expect(pdfDayColor(1)).toBe('#e5c879');
    expect(pdfDayColor(9)).toBe(pdfDayColor(1));
  });
});

describe('route overview panels', () => {
  it('draws one panel per city when stops are in several cities', async () => {
    const { overviewPanels } = await import('../src/services/tripPdf.service.js');
    const second = { ...trip.destinations[0]!, id: 'link-2', cityId: 'istanbul', name: 'Istanbul', latitude: 41.01, longitude: 28.98 };
    const twoCities: SharedTrip = {
      ...trip,
      destinations: [...trip.destinations, second],
      days: [
        ...trip.days,
        { dayNumber: 4, date: '2027-05-04', stops: [{ ...stop('e', 4, 0, [41.0, 28.97]), destinationId: null }, { ...stop('f', 4, 1, [41.02, 28.99]), destinationId: 'link-2' }] },
      ],
    };
    const panels = overviewPanels(twoCities, routePoints(twoCities));
    expect(panels.map((panel) => [panel.label, panel.points.length])).toEqual([
      ['İzmir', 3],
      ['Istanbul', 2],
    ]);
    expect(pageCount(await renderTripPdf(twoCities, noPhotos))).toBeGreaterThanOrEqual(2);
  });

  it('keeps one panel for a single-city trip', async () => {
    const { overviewPanels } = await import('../src/services/tripPdf.service.js');
    expect(overviewPanels(trip, routePoints(trip))).toHaveLength(1);
  });
});

describe('itinerary extras', () => {
  it('finds the city a day is spent in', async () => {
    const { dayCityOf } = await import('../src/services/tripPdf.service.js');
    expect(dayCityOf(trip.days[0]!.stops, trip.destinations)?.name).toBe('İzmir');
    expect(dayCityOf([], trip.destinations)).toBeNull();
    expect(dayCityOf([{ ...stop('z', 1, 0, null), destinationId: null }], trip.destinations)).toBeNull();
  });

  it('renders destination notes and part-of-day sections', async () => {
    const timed: SharedTrip = {
      ...trip,
      days: [
        {
          dayNumber: 1,
          date: '2027-05-01',
          stops: [
            { ...stop('m', 1, 0, [38.419, 27.128]), startTime: '09:00' },
            { ...stop('n', 1, 1, [38.43, 27.14]), startTime: '14:00' },
            { ...stop('o', 1, 2, [38.42, 27.13]), startTime: '19:30' },
          ],
        },
        ...trip.days.slice(1),
      ],
    };
    const pdf = await renderTripPdf(timed, noPhotos, {
      destinations: [{ name: 'İzmir', country: 'Türkiye', description: 'A port city on the Aegean coast.' }],
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(pageCount(await renderTripPdf(timed, noPhotos)));
  });
});

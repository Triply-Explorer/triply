/** PDF downloads of a trip: for its owner and members, and for anyone with an active share link. */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { SharedTrip } from '../types/collaboration.js';
import { loadCities } from './ai/aiCatalog.js';
import { getDestinationImages } from './images.service.js';
import { getTripPhoto } from './photo.service.js';
import { sharedTripForPdf } from './share.service.js';
import { readTripSnapshot } from './trip.service.js';
import { requireTripRole } from './tripAccess.js';
import { type CoverPhoto, type DestinationNote, pdfFileName, renderTripPdf } from './tripPdf.service.js';

export interface PdfFile {
  fileName: string;
  data: Buffer;
}

const COVER_TIMEOUT_MS = 4_000;
const COVER_MAX_BYTES = 6 * 1024 * 1024;

/**
 * The first destination's Unsplash photo (the same one the app shows), as a JPEG for the cover,
 * with its photographer credit. Decorative: no key, a slow or failed download, or anything but
 * a JPEG/PNG from Unsplash's image host leaves the cover without a photo.
 */
export async function loadCoverPhoto(trip: SharedTrip): Promise<CoverPhoto | null> {
  const first = trip.destinations[0];
  if (first === undefined) return null;
  try {
    const image = (await getDestinationImages(first.cityId))?.images[0];
    if (image === undefined) return null;
    const url = new URL(image.url);
    if (url.protocol !== 'https:' || url.hostname !== 'images.unsplash.com') return null;
    url.searchParams.set('fm', 'jpg');
    url.searchParams.set('w', '1400');
    url.searchParams.set('q', '78');
    const response = await fetch(url, { signal: AbortSignal.timeout(COVER_TIMEOUT_MS), redirect: 'error' });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !/^image\/(jpeg|png)\b/.test(type)) return null;
    if (Number(response.headers.get('content-length') ?? 0) > COVER_MAX_BYTES) return null;
    const data = Buffer.from(await response.arrayBuffer());
    return data.length > COVER_MAX_BYTES ? null : { data, credit: image.attribution ?? 'Photo from Unsplash' };
  } catch {
    return null;
  }
}

/** Catalog descriptions of the trip's cities, for the PDF's destinations section. Decorative: a failure leaves it out. */
export async function loadDestinationNotes(trip: SharedTrip): Promise<DestinationNote[]> {
  if (trip.destinations.length === 0) return [];
  try {
    const cities = await loadCities([...new Set(trip.destinations.map((d) => d.cityId))]);
    return cities.flatMap((city) =>
      city.description ? [{ name: city.name, country: city.countryName, description: city.description }] : [],
    );
  } catch {
    return [];
  }
}

const loaderFor = (tripId: string) => (photoId: string) => getTripPhoto(prisma, tripId, photoId).catch(() => undefined);

export async function tripPdf(userId: string, tripId: string): Promise<PdfFile> {
  await requireTripRole(prisma, userId, tripId, 'VIEWER');
  const trip = await prisma.$transaction((tx) => readTripSnapshot(tx, tripId), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
  const [cover, destinations] = await Promise.all([loadCoverPhoto(trip), loadDestinationNotes(trip)]);
  return { fileName: pdfFileName(trip.name), data: await renderTripPdf(trip, loaderFor(tripId), { cover, destinations }) };
}

export async function sharedTripPdf(token: string): Promise<PdfFile> {
  const { tripId, trip } = await sharedTripForPdf(token);
  const [cover, destinations] = await Promise.all([loadCoverPhoto(trip), loadDestinationNotes(trip)]);
  return { fileName: pdfFileName(trip.name), data: await renderTripPdf(trip, loaderFor(tripId), { cover, destinations }) };
}

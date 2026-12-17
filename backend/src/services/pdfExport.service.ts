/** PDF downloads of a trip: for its owner and members, and for anyone with an active share link. */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import { getTripPhoto } from './photo.service.js';
import { sharedTripForPdf } from './share.service.js';
import { readTripSnapshot } from './trip.service.js';
import { requireTripRole } from './tripAccess.js';
import { pdfFileName, renderTripPdf } from './tripPdf.service.js';

export interface PdfFile {
  fileName: string;
  data: Buffer;
}

const loaderFor = (tripId: string) => (photoId: string) => getTripPhoto(prisma, tripId, photoId).catch(() => undefined);

export async function tripPdf(userId: string, tripId: string): Promise<PdfFile> {
  await requireTripRole(prisma, userId, tripId, 'VIEWER');
  const trip = await prisma.$transaction((tx) => readTripSnapshot(tx, tripId), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
  return { fileName: pdfFileName(trip.name), data: await renderTripPdf(trip, loaderFor(tripId)) };
}

export async function sharedTripPdf(token: string): Promise<PdfFile> {
  const { tripId, trip } = await sharedTripForPdf(token);
  return { fileName: pdfFileName(trip.name), data: await renderTripPdf(trip, loaderFor(tripId)) };
}

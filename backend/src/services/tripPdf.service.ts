/**
 * The trip as a printable A4 PDF (api-contract §7.9): title, dates, route, then every day with
 * its stops, notes and up to two photos per stop. Built with PDFKit and an embedded DejaVu Sans
 * subset (assets/fonts), so Turkish and other Latin letters (ş, ğ, İ, ł, ő…) print correctly.
 * WebP photos are left out: PDFKit embeds only JPEG and PNG.
 */
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { SharedTrip } from '../types/collaboration.js';
import type { TripStop } from '../types/trip.js';
import type { PhotoFile } from './photo.service.js';

const FONT_REGULAR = fileURLToPath(new URL('../../assets/fonts/DejaVuSans.ttf', import.meta.url));
const FONT_BOLD = fileURLToPath(new URL('../../assets/fonts/DejaVuSans-Bold.ttf', import.meta.url));

const NAVY = '#0b1d40';
const ACCENT = '#f26b3a';
const MUTED = '#5b6b82';
const LINE = '#d9e2ef';
const MARGIN = 50;
const PHOTOS_PER_STOP = 2;
const PHOTO_HEIGHT = 110;

export type PhotoLoader = (photoId: string) => Promise<PhotoFile | undefined>;

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

export function formatDateRange(startDate: string, endDate: string): string {
  const days = Math.round((asDate(endDate).getTime() - asDate(startDate).getTime()) / 86_400_000) + 1;
  const range = startDate === endDate ? DATE_FORMAT.format(asDate(startDate)) : `${DATE_FORMAT.format(asDate(startDate))} – ${DATE_FORMAT.format(asDate(endDate))}`;
  return `${range} · ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** A safe file name for Content-Disposition: letters, digits and dashes. */
export function pdfFileName(tripName: string): string {
  const base = tripName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
  return `${base || 'trip'}-itinerary.pdf`;
}

async function loadPhotos(stop: TripStop, loadPhoto: PhotoLoader): Promise<Buffer[]> {
  const printable = stop.photos.filter((photo) => photo.contentType === 'image/jpeg' || photo.contentType === 'image/png');
  const files = await Promise.all(printable.slice(0, PHOTOS_PER_STOP).map((photo) => loadPhoto(photo.id)));
  return files.filter((file): file is PhotoFile => file !== undefined).map((file) => file.data);
}

export async function renderTripPdf(trip: SharedTrip, loadPhoto: PhotoLoader): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: trip.name, Author: trip.owner.displayName, Creator: 'Triply' },
  });
  doc.registerFont('Regular', FONT_REGULAR);
  doc.registerFont('Bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 20;
  const ensureSpace = (height: number) => {
    if (doc.y + height > bottom()) doc.addPage();
  };

  // Title block
  doc.font('Bold').fontSize(10).fillColor(ACCENT).text('TRIPLY · TRAVEL PLAN', { characterSpacing: 2 });
  doc.moveDown(0.4);
  doc.font('Bold').fontSize(26).fillColor(NAVY).text(trip.name, { width });
  doc.moveDown(0.2);
  doc.font('Regular').fontSize(12).fillColor(MUTED).text(formatDateRange(trip.startDate, trip.endDate));
  doc.text(`Planned by ${trip.owner.displayName}`);
  doc.moveDown(0.8);

  if (trip.destinations.length > 0) {
    doc.font('Bold').fontSize(11).fillColor(NAVY).text('Route');
    doc.moveDown(0.2);
    const route = trip.destinations.map((d) => `${d.name}, ${d.country}`).join('  →  ');
    doc.font('Regular').fontSize(11).fillColor(NAVY).text(route, { width });
    doc.moveDown(0.8);
  }
  doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).strokeColor(LINE).lineWidth(1).stroke();
  doc.moveDown(0.8);

  const cityName = new Map(trip.destinations.map((d) => [d.id, d.name]));

  for (const day of trip.days) {
    ensureSpace(60);
    doc.font('Bold').fontSize(15).fillColor(NAVY).text(`Day ${day.dayNumber}`, { continued: true });
    doc.font('Regular').fontSize(12).fillColor(MUTED).text(`   ${DAY_FORMAT.format(asDate(day.date))}`);
    doc.moveDown(0.3);
    if (day.stops.length === 0) {
      doc.font('Regular').fontSize(10.5).fillColor(MUTED).text('Free day — nothing planned yet.', { indent: 14 });
      doc.moveDown(0.8);
      continue;
    }
    for (const stop of day.stops) {
      const photos = await loadPhotos(stop, loadPhoto);
      const meta = [stop.startTime, stop.destinationId ? cityName.get(stop.destinationId) : undefined, stop.address]
        .filter((part): part is string => typeof part === 'string' && part.length > 0)
        .join(' · ');
      doc.font('Regular').fontSize(10.5);
      const noteHeight = stop.note ? doc.heightOfString(stop.note, { width: width - 14 }) : 0;
      ensureSpace(36 + noteHeight + (photos.length > 0 ? PHOTO_HEIGHT + 10 : 0));

      const top = doc.y;
      doc.circle(MARGIN + 4, top + 7, 3.5).fillColor(ACCENT).fill();
      doc.font('Bold').fontSize(12).fillColor(NAVY).text(stop.name, MARGIN + 14, top, { width: width - 14 });
      if (meta) doc.font('Regular').fontSize(9.5).fillColor(MUTED).text(meta, { width: width - 14 });
      if (stop.note) {
        doc.moveDown(0.15);
        doc.font('Regular').fontSize(10.5).fillColor(NAVY).text(stop.note, { width: width - 14 });
      }
      if (photos.length > 0) {
        doc.moveDown(0.4);
        const y = doc.y;
        const photoWidth = (width - 14 - 10 * (PHOTOS_PER_STOP - 1)) / PHOTOS_PER_STOP;
        photos.forEach((data, index) => {
          try {
            doc.image(data, MARGIN + 14 + index * (photoWidth + 10), y, { fit: [photoWidth, PHOTO_HEIGHT] });
          } catch {
            // A damaged image is left out; the rest of the PDF is still useful.
          }
        });
        doc.y = y + PHOTO_HEIGHT;
      }
      doc.x = MARGIN;
      doc.moveDown(0.8);
    }
    doc.moveDown(0.3);
  }

  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    // Writing inside the bottom margin must not start a new page.
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN + 10;
    doc.font('Regular').fontSize(8.5).fillColor(MUTED);
    doc.text(`${trip.name} · Triply`, MARGIN, y, { width: width / 2, lineBreak: false });
    doc.text(`Page ${index + 1} of ${range.count}`, MARGIN + width / 2, y, { width: width / 2, align: 'right', lineBreak: false });
  }
  doc.end();
  return finished;
}

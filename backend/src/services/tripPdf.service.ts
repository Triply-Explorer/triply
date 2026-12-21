/**
 * The trip as a printable A4 PDF (api-contract §7.9): a midnight cover (destination photo when
 * available), the route with a straight-line overview map coloured by day, then every day with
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

/** A destination photo for the cover (JPEG or PNG) and its required credit line. */
export interface CoverPhoto {
  data: Buffer;
  credit: string;
}

export interface PdfExtras {
  /** Shown on the cover when available; the cover works without it. */
  cover?: CoverPhoto | null;
}

/** The same day colours as the Triply AI map, so the PDF and the screen match. */
const DAY_COLORS = ['#e5c879', '#6fc7d9', '#ef9a7a', '#a99cf0', '#8fd1a1', '#f0b35c', '#e993b9', '#7fa8f0'] as const;
export const pdfDayColor = (dayNumber: number): string =>
  DAY_COLORS[(Math.max(1, dayNumber) - 1) % DAY_COLORS.length] ?? DAY_COLORS[0];

const MIDNIGHT = '#0c1625';
const MIDNIGHT_SOFT = '#13223a';
const GOLD = '#e5c879';
const MOON = '#dce4ef';
const MAP_HEIGHT = 230;

interface MapPoint {
  dayNumber: number;
  order: number;
  latitude: number;
  longitude: number;
  /** The trip city (TripDestination.id) the stop belongs to, or null. */
  destinationId: string | null;
}

export interface OverviewPanel {
  /** The city the panel shows; null for one panel of the whole trip. */
  label: string | null;
  points: MapPoint[];
}

/**
 * The overview's panels: one for the whole trip when its stops are in one city, otherwise one
 * per city (cities far apart would shrink each city's stops into a single dot). A stop without
 * a city goes to the nearest trip city.
 */
export function overviewPanels(trip: SharedTrip, points: MapPoint[]): OverviewPanel[] {
  if (trip.destinations.length <= 1) return [{ label: trip.destinations[0]?.name ?? null, points }];
  const known = new Set(trip.destinations.map((city) => city.id));
  const nearest = (point: MapPoint) =>
    trip.destinations.reduce((best, city) =>
      (city.latitude - point.latitude) ** 2 + (city.longitude - point.longitude) ** 2 <
      (best.latitude - point.latitude) ** 2 + (best.longitude - point.longitude) ** 2
        ? city
        : best,
    ).id;
  const panels = trip.destinations
    .map((city) => ({
      label: city.name,
      points: points.filter((point) => (point.destinationId !== null && known.has(point.destinationId) ? point.destinationId : nearest(point)) === city.id),
    }))
    .filter((panel) => panel.points.length > 0);
  return panels.length <= 1 ? [{ label: panels[0]?.label ?? null, points }] : panels;
}

/** Every located stop, day by day in visit order. */
export function routePoints(trip: SharedTrip): MapPoint[] {
  return trip.days.flatMap((day) =>
    day.stops
      .filter((stop): stop is TripStop & { latitude: number; longitude: number } => stop.latitude !== null && stop.longitude !== null)
      .map((stop, index) => ({
        dayNumber: day.dayNumber,
        order: index + 1,
        latitude: stop.latitude,
        longitude: stop.longitude,
        destinationId: stop.destinationId,
      })),
  );
}

/**
 * A flat projection of the points into a box: longitude scaled by cos(latitude) so short trips
 * keep their real shape. Points sharing one place land in the middle.
 */
export function projectInto(
  points: { latitude: number; longitude: number }[],
  box: { x: number; y: number; width: number; height: number; padding: number },
): (point: { latitude: number; longitude: number }) => [number, number] {
  const lats = points.map((p) => p.latitude);
  const lons = points.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = (maxLon - minLon) * k;
  const spanY = maxLat - minLat;
  const innerW = box.width - box.padding * 2;
  const innerH = box.height - box.padding * 2;
  const scale = Math.min(spanX > 0 ? innerW / spanX : Infinity, spanY > 0 ? innerH / spanY : Infinity);
  const usable = Number.isFinite(scale) ? scale : 0;
  const offsetX = box.x + box.padding + (innerW - spanX * usable) / 2;
  const offsetY = box.y + box.padding + (innerH - spanY * usable) / 2;
  return (point) => [offsetX + (point.longitude - minLon) * k * usable, offsetY + (maxLat - point.latitude) * usable];
}

export async function renderTripPdf(trip: SharedTrip, loadPhoto: PhotoLoader, extras: PdfExtras = {}): Promise<Buffer> {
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
  const stopCount = trip.days.reduce((sum, day) => sum + day.stops.length, 0);

  // ---- Cover: midnight navy, champagne type, the destination photo when there is one. ----
  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  doc.rect(0, 0, pageWidth, pageHeight).fill(MIDNIGHT);
  let photoBottom = 0;
  if (extras.cover) {
    const photoHeight = pageHeight * 0.56;
    let drawn = false;
    doc.save();
    doc.rect(0, 0, pageWidth, photoHeight).clip();
    try {
      doc.image(extras.cover.data, 0, 0, { cover: [pageWidth, photoHeight], align: 'center', valign: 'center' });
      drawn = true;
    } catch {
      // A photo PDFKit cannot read: the cover stays plain navy.
    }
    doc.restore();
    if (drawn) {
      const fade = doc.linearGradient(0, photoHeight * 0.45, 0, photoHeight);
      fade.stop(0, MIDNIGHT, 0).stop(1, MIDNIGHT, 1);
      doc.rect(0, 0, pageWidth, photoHeight).fill(fade);
      photoBottom = photoHeight;
    }
  }
  const coverTop = Math.max(photoBottom - 40, pageHeight * 0.3);
  doc.rect(MARGIN, coverTop, 46, 2).fill(GOLD);
  doc.font('Bold').fontSize(10).fillColor(GOLD).text('TRIPLY · TRAVEL PLAN', MARGIN, coverTop + 16, { characterSpacing: 3 });
  doc.font('Bold').fontSize(34).fillColor('#ffffff').text(trip.name, MARGIN, coverTop + 38, { width });
  doc.moveDown(0.4);
  doc.font('Regular').fontSize(13).fillColor(MOON).text(formatDateRange(trip.startDate, trip.endDate), { width });
  if (trip.destinations.length > 0) {
    doc.moveDown(0.6);
    doc.font('Bold').fontSize(12).fillColor(GOLD).text(trip.destinations.map((d) => d.name).join('  ·  '), { width });
    const countries = [...new Set(trip.destinations.map((d) => d.country))].join(', ');
    doc.font('Regular').fontSize(10.5).fillColor('#9eafc3').text(countries, { width });
  }
  doc.moveDown(1.2);
  const summary = [
    `${trip.days.length} ${trip.days.length === 1 ? 'day' : 'days'}`,
    `${trip.destinations.length} ${trip.destinations.length === 1 ? 'city' : 'cities'}`,
    `${stopCount} ${stopCount === 1 ? 'stop' : 'stops'}`,
  ].join('   ·   ');
  doc.font('Regular').fontSize(10.5).fillColor('#9eafc3').text(summary, { width });
  doc.text(`Planned by ${trip.owner.displayName}`, { width });
  if (photoBottom > 0 && extras.cover) {
    // Inside the bottom margin: must not start a new page.
    doc.page.margins.bottom = 0;
    doc.font('Regular').fontSize(7.5).fillColor('#7d8ea4');
    doc.text(extras.cover.credit, MARGIN, pageHeight - MARGIN - 4, { width, align: 'right', lineBreak: false });
  }

  // ---- Overview page: route and the straight-line map of the stops. ----
  doc.addPage();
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

  const points = routePoints(trip);
  if (points.length > 0) {
    const panels = overviewPanels(trip, points);
    const columns = panels.length === 1 ? 1 : 2;
    const gap = 12;
    const panelWidth = (width - gap * (columns - 1)) / columns;
    const panelHeight = panels.length === 1 ? MAP_HEIGHT : panels.length === 2 ? 200 : 160;
    ensureSpace(panelHeight + 70);
    doc.font('Bold').fontSize(11).fillColor(NAVY).text('Route overview');
    doc.moveDown(0.3);
    let rowTop = doc.y;
    let lastBottom = rowTop;
    panels.forEach((panel, index) => {
      const column = index % columns;
      if (index > 0 && column === 0) {
        rowTop += panelHeight + gap;
        if (rowTop + panelHeight > bottom()) {
          doc.addPage();
          rowTop = doc.y;
        }
      }
      const box = { x: MARGIN + column * (panelWidth + gap), y: rowTop, width: panelWidth, height: panelHeight, padding: 26 };
      lastBottom = box.y + box.height;
      doc.roundedRect(box.x, box.y, box.width, box.height, 12).fill(MIDNIGHT);
      const single = panels.length === 1;
      // One panel: the whole trip with its cities; several: each city's own stops.
      const project = projectInto(single ? [...panel.points, ...trip.destinations] : panel.points, box);
      if (single) {
        doc.font('Regular').fontSize(7.5).fillColor('#7d8ea4');
        for (const city of trip.destinations) {
          const [x, y] = project(city);
          if (x >= box.x && x <= box.x + box.width - 40 && y >= box.y && y <= box.y + box.height - 10) {
            doc.circle(x, y, 1.6).fill('#3b5179');
            doc.fillColor('#7d8ea4').text(city.name, x + 4, y + 2, { lineBreak: false });
          }
        }
      } else if (panel.label !== null) {
        doc.font('Bold').fontSize(8.5).fillColor(GOLD).text(panel.label.toUpperCase(), box.x + 12, box.y + 10, {
          width: box.width - 24,
          lineBreak: false,
          characterSpacing: 1.5,
        });
      }
      for (const day of trip.days) {
        const dayPoints = panel.points.filter((point) => point.dayNumber === day.dayNumber);
        const color = pdfDayColor(day.dayNumber);
        dayPoints.forEach((point, pointIndex) => {
          if (pointIndex === 0) return;
          const previous = dayPoints[pointIndex - 1];
          if (previous === undefined) return;
          doc.moveTo(...project(previous)).lineTo(...project(point)).strokeColor(color).strokeOpacity(0.85).lineWidth(1.4).stroke();
        });
        doc.strokeOpacity(1);
        for (const point of dayPoints) {
          const [x, y] = project(point);
          doc.circle(x, y, 3.4).lineWidth(1).fillAndStroke(color, MIDNIGHT);
        }
      }
    });
    doc.y = lastBottom + 8;
    doc.x = MARGIN;
    // Legend: one swatch per day that has located stops.
    const legendDays = trip.days.filter((day) => points.some((point) => point.dayNumber === day.dayNumber));
    let legendX = MARGIN;
    let legendY = doc.y;
    doc.font('Regular').fontSize(8.5);
    for (const day of legendDays) {
      const label = `Day ${day.dayNumber}`;
      const itemWidth = 14 + doc.widthOfString(label) + 14;
      if (legendX + itemWidth > MARGIN + width) {
        legendX = MARGIN;
        legendY += 14;
      }
      doc.circle(legendX + 4, legendY + 4.5, 3.4).fill(pdfDayColor(day.dayNumber));
      doc.fillColor(MUTED).text(label, legendX + 11, legendY, { lineBreak: false });
      legendX += itemWidth;
    }
    doc.x = MARGIN;
    doc.y = legendY + 16;
    doc.font('Regular').fontSize(8.5).fillColor(MUTED).text(
      "Straight lines join each day's stops in visit order. They are not roads, distances or travel times.",
      { width },
    );
    doc.moveDown(0.8);
  }
  doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).strokeColor(LINE).lineWidth(1).stroke();
  doc.moveDown(0.8);

  const cityName = new Map(trip.destinations.map((d) => [d.id, d.name]));

  for (const day of trip.days) {
    ensureSpace(60);
    const color = pdfDayColor(day.dayNumber);
    const headerTop = doc.y;
    doc.roundedRect(MARGIN, headerTop + 2, 4, 16, 2).fill(color);
    doc.font('Bold').fontSize(15).fillColor(NAVY).text(`Day ${day.dayNumber}`, MARGIN + 12, headerTop, { continued: true });
    doc.font('Regular').fontSize(12).fillColor(MUTED).text(`   ${DAY_FORMAT.format(asDate(day.date))}`);
    doc.x = MARGIN;
    doc.moveDown(0.3);
    if (day.stops.length === 0) {
      doc.font('Regular').fontSize(10.5).fillColor(MUTED).text('Free day — nothing planned yet.', { indent: 14 });
      doc.moveDown(0.8);
      continue;
    }
    for (const [index, stop] of day.stops.entries()) {
      const photos = await loadPhotos(stop, loadPhoto);
      const meta = [stop.startTime, stop.destinationId ? cityName.get(stop.destinationId) : undefined, stop.address]
        .filter((part): part is string => typeof part === 'string' && part.length > 0)
        .join(' · ');
      doc.font('Regular').fontSize(10.5);
      const noteHeight = stop.note ? doc.heightOfString(stop.note, { width: width - 18 }) : 0;
      ensureSpace(36 + noteHeight + (photos.length > 0 ? PHOTO_HEIGHT + 10 : 0));

      const top = doc.y;
      doc.circle(MARGIN + 6, top + 7, 6.5).fill(MIDNIGHT_SOFT);
      doc.font('Bold').fontSize(7.5).fillColor(color).text(String(index + 1), MARGIN, top + 3.4, { width: 12, align: 'center', lineBreak: false });
      doc.font('Bold').fontSize(12).fillColor(NAVY).text(stop.name, MARGIN + 18, top, { width: width - 18 });
      if (meta) doc.font('Regular').fontSize(9.5).fillColor(MUTED).text(meta, { width: width - 18 });
      if (stop.note) {
        doc.moveDown(0.15);
        doc.font('Regular').fontSize(10.5).fillColor(NAVY).text(stop.note, { width: width - 18 });
      }
      if (photos.length > 0) {
        doc.moveDown(0.4);
        const y = doc.y;
        const photoWidth = (width - 18 - 10 * (PHOTOS_PER_STOP - 1)) / PHOTOS_PER_STOP;
        photos.forEach((data, photoIndex) => {
          try {
            doc.image(data, MARGIN + 18 + photoIndex * (photoWidth + 10), y, { fit: [photoWidth, PHOTO_HEIGHT] });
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

  // Footer on every page but the cover
  const range = doc.bufferedPageRange();
  for (let index = range.start + 1; index < range.start + range.count; index += 1) {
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

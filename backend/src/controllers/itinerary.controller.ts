import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import { createStop, deleteStop, reorderDay, updateStop } from '../services/itinerary.service.js';
import { addStopPhoto, deleteStopPhoto, getStopPhoto, readUpload, type PhotoFile } from '../services/photo.service.js';
import { tripPdf, type PdfFile } from '../services/pdfExport.service.js';
import { getRouteSuggestion, type RouteSuggestion } from '../services/routeSuggestion.service.js';
import { reorderTripDestinations } from '../services/trip.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { StopPhoto, Trip, TripDay, TripStop } from '../types/trip.js';
import {
  createStopBodySchema,
  dayParamsSchema,
  photoParamsSchema,
  reorderDestinationsBodySchema,
  reorderStopsBodySchema,
  stopParamsSchema,
  updateStopBodySchema,
} from '../validators/itinerary.validators.js';
import { tripParamsSchema } from '../validators/trip.validators.js';
import { parseOrThrow } from '../validators/validate.js';

const PATH_ERROR = 'Invalid path parameters';
const BODY_ERROR = 'Invalid request body';

/** Sends an image read from trip_stop_photos (only JPEG, PNG or WebP ever get there). */
export function sendPhoto(res: Response, photo: PhotoFile): void {
  res.type(photo.contentType);
  res.set('Content-Disposition', 'inline');
  res.status(200).send(photo.data);
}

export function sendPdf(res: Response, pdf: PdfFile): void {
  res.type('application/pdf');
  // filename is plain ASCII already (pdfFileName); filename* states it for UTF-8 aware clients too.
  res.set('Content-Disposition', `attachment; filename="${pdf.fileName}"; filename*=UTF-8''${encodeURIComponent(pdf.fileName)}`);
  res.status(200).send(pdf.data);
}

/** PUT /trips/:tripId/destinations/order */
export async function putDestinationOrder(req: Request, res: Response<ApiDataResponse<Trip>>): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  const { destinationIds } = parseOrThrow(reorderDestinationsBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await reorderTripDestinations(authOf(res).userId, tripId, destinationIds) });
}

/** POST /trips/:tripId/stops */
export async function postStop(req: Request, res: Response<ApiDataResponse<TripStop> & { message: string }>): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(createStopBodySchema, req.body, BODY_ERROR);
  const stop = await createStop(authOf(res).userId, tripId, body);
  res.status(201).json({ success: true, message: 'Stop added', data: stop });
}

/** PATCH /trips/:tripId/stops/:stopId */
export async function patchStop(req: Request, res: Response<ApiDataResponse<TripStop>>): Promise<void> {
  const { tripId, stopId } = parseOrThrow(stopParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(updateStopBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await updateStop(authOf(res).userId, tripId, stopId, body) });
}

/** DELETE /trips/:tripId/stops/:stopId */
export async function removeStop(req: Request, res: Response): Promise<void> {
  const { tripId, stopId } = parseOrThrow(stopParamsSchema, req.params, PATH_ERROR);
  await deleteStop(authOf(res).userId, tripId, stopId);
  res.status(204).end();
}

/** PUT /trips/:tripId/days/:dayNumber/order */
export async function putDayOrder(req: Request, res: Response<ApiDataResponse<TripDay>>): Promise<void> {
  const { tripId, dayNumber } = parseOrThrow(dayParamsSchema, req.params, PATH_ERROR);
  const { stopIds } = parseOrThrow(reorderStopsBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await reorderDay(authOf(res).userId, tripId, dayNumber, stopIds) });
}

/** POST /trips/:tripId/stops/:stopId/photos (raw image body) */
export async function postStopPhoto(req: Request, res: Response<ApiDataResponse<StopPhoto> & { message: string }>): Promise<void> {
  const { tripId, stopId } = parseOrThrow(stopParamsSchema, req.params, PATH_ERROR);
  const file = readUpload(req.body);
  const photo = await addStopPhoto(authOf(res).userId, tripId, stopId, file);
  res.status(201).json({ success: true, message: 'Photo added', data: photo });
}

/** GET /trips/:tripId/stops/:stopId/photos/:photoId */
export async function getStopPhotoFile(req: Request, res: Response): Promise<void> {
  const { tripId, stopId, photoId } = parseOrThrow(photoParamsSchema, req.params, PATH_ERROR);
  sendPhoto(res, await getStopPhoto(authOf(res).userId, tripId, stopId, photoId));
}

/** DELETE /trips/:tripId/stops/:stopId/photos/:photoId */
export async function removeStopPhoto(req: Request, res: Response): Promise<void> {
  const { tripId, stopId, photoId } = parseOrThrow(photoParamsSchema, req.params, PATH_ERROR);
  await deleteStopPhoto(authOf(res).userId, tripId, stopId, photoId);
  res.status(204).end();
}

/** GET /trips/:tripId/pdf */
export async function getTripPdf(req: Request, res: Response): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  sendPdf(res, await tripPdf(authOf(res).userId, tripId));
}

/** GET /trips/:tripId/route-suggestion */
export async function getTripRouteSuggestion(req: Request, res: Response<ApiDataResponse<RouteSuggestion>>): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  res.status(200).json({ success: true, data: await getRouteSuggestion(authOf(res).userId, tripId) });
}

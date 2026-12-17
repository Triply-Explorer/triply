import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import {
  addTripDestination,
  createTrip,
  deleteTrip,
  getTrip,
  listTrips,
  removeTripDestination,
  updateTrip,
} from '../services/trip.service.js';
import type { ApiDataResponse, PageMeta } from '../types/api.js';
import type { Trip, TripDestination, TripDetail } from '../types/trip.js';
import { pageQuerySchema } from '../validators/catalog.validators.js';
import {
  addDestinationBodySchema,
  createTripBodySchema,
  tripDestinationParamsSchema,
  tripParamsSchema,
  updateTripBodySchema,
} from '../validators/trip.validators.js';
import { parseOrThrow } from '../validators/validate.js';

type TripParams = { tripId: string };
type TripDestinationParams = { tripId: string; destinationId: string };

const tripIdOf = (req: Request<TripParams>) => parseOrThrow(tripParamsSchema, req.params, 'Invalid path parameters').tripId;

/** GET /trips: the user's trips by start date, oldest first. An empty list when there are none. */
export async function getTrips(req: Request, res: Response<ApiDataResponse<Trip[], PageMeta>>): Promise<void> {
  const { page, limit } = parseOrThrow(pageQuerySchema, req.query, 'Invalid query parameters');
  const { items, total } = await listTrips(authOf(res).userId, page, limit);
  res.status(200).json({ success: true, data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function postTrip(req: Request, res: Response<ApiDataResponse<Trip> & { message: string }>): Promise<void> {
  const body = parseOrThrow(createTripBodySchema, req.body, 'Invalid request body');
  const trip = await createTrip(authOf(res).userId, body);
  res.status(201).json({ success: true, message: 'Trip created', data: trip });
}

/** GET /trips/:tripId: the trip with its day-by-day itinerary. */
export async function getTripById(req: Request<TripParams>, res: Response<ApiDataResponse<TripDetail>>): Promise<void> {
  const tripId = tripIdOf(req);
  res.status(200).json({ success: true, data: await getTrip(authOf(res).userId, tripId) });
}

export async function putTrip(req: Request<TripParams>, res: Response<ApiDataResponse<Trip> & { message: string }>): Promise<void> {
  const tripId = tripIdOf(req);
  const body = parseOrThrow(updateTripBodySchema, req.body, 'Invalid request body');
  const trip = await updateTrip(authOf(res).userId, tripId, body);
  res.status(200).json({ success: true, message: 'Trip updated', data: trip });
}

export async function removeTrip(req: Request<TripParams>, res: Response): Promise<void> {
  const tripId = tripIdOf(req);
  await deleteTrip(authOf(res).userId, tripId);
  res.status(204).end();
}

export async function postTripDestination(
  req: Request<TripParams>,
  res: Response<ApiDataResponse<TripDestination> & { message: string }>,
): Promise<void> {
  const tripId = tripIdOf(req);
  const { cityId } = parseOrThrow(addDestinationBodySchema, req.body, 'Invalid request body');
  const destination = await addTripDestination(authOf(res).userId, tripId, cityId);
  res.status(201).json({ success: true, message: 'Destination added to trip', data: destination });
}

export async function removeTripDestinationById(req: Request<TripDestinationParams>, res: Response): Promise<void> {
  const { tripId, destinationId } = parseOrThrow(tripDestinationParamsSchema, req.params, 'Invalid path parameters');
  await removeTripDestination(authOf(res).userId, tripId, destinationId);
  res.status(204).end();
}

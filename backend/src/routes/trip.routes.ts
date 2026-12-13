import { Router } from 'express';
import {
  getTripById,
  getTrips,
  postTrip,
  postTripDestination,
  putTrip,
  removeTrip,
  removeTripDestinationById,
} from '../controllers/trip.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const tripRouter = Router();

tripRouter.use(requireAuth);
tripRouter.get('/', getTrips);
tripRouter.post('/', postTrip);
tripRouter.get('/:tripId', getTripById);
// PUT is the agreed method; PATCH is accepted too because both update only the fields sent.
tripRouter.put('/:tripId', putTrip);
tripRouter.patch('/:tripId', putTrip);
tripRouter.delete('/:tripId', removeTrip);
tripRouter.post('/:tripId/destinations', postTripDestination);
tripRouter.delete('/:tripId/destinations/:destinationId', removeTripDestinationById);

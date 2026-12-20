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
import {
  deleteInvitation,
  deleteMember,
  getInvitations,
  getMembers,
  postInvitation,
  postLeave,
} from '../controllers/tripSharing.controller.js';
import { invitationCreateRateLimit } from '../middleware/rateLimit.js';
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
// Shared trips (api-contract §7.6). Roles are checked in the services.
tripRouter.get('/:tripId/members', getMembers);
tripRouter.delete('/:tripId/members/:userId', deleteMember);
tripRouter.post('/:tripId/leave', postLeave);
tripRouter.post('/:tripId/invitations', invitationCreateRateLimit, postInvitation);
tripRouter.get('/:tripId/invitations', getInvitations);
tripRouter.delete('/:tripId/invitations/:invitationId', deleteInvitation);

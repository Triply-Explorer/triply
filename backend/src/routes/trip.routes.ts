import express, { Router } from 'express';
import { postApplyTripProposal, postTripChat, postTripItinerary } from '../controllers/ai.controller.js';
import {
  deleteInvitation,
  deleteMember,
  deleteShareLink,
  getShareLink,
  getTripMembers,
  patchMember,
  postInvitation,
  postShareLink,
} from '../controllers/collaboration.controller.js';
import {
  getStopPhotoFile,
  getTripRouteSuggestion,
  getTripPdf,
  patchStop,
  postStop,
  postStopPhoto,
  putDayOrder,
  putDestinationOrder,
  removeStop,
  removeStopPhoto,
} from '../controllers/itinerary.controller.js';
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
  deleteInvitation as deleteInviteLink,
  getInvitations as getInviteLinks,
  postInvitation as postInviteLink,
  postLeave,
} from '../controllers/tripSharing.controller.js';
import { aiRateLimit, invitationCreateRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { MAX_PHOTO_BYTES, PHOTO_CONTENT_TYPES } from '../services/photo.service.js';

export const tripRouter = Router();

/** Photo uploads are the raw image; other content types leave the body empty (→ 415). */
const rawImage = express.raw({ type: [...PHOTO_CONTENT_TYPES], limit: MAX_PHOTO_BYTES });

tripRouter.use(requireAuth);
tripRouter.get('/', getTrips);
tripRouter.post('/', postTrip);
tripRouter.get('/:tripId', getTripById);
// PUT is the agreed method; PATCH is accepted too because both update only the fields sent.
tripRouter.put('/:tripId', putTrip);
tripRouter.patch('/:tripId', putTrip);
tripRouter.delete('/:tripId', removeTrip);
tripRouter.get('/:tripId/pdf', getTripPdf);

// Cities of the trip (§7.3)
tripRouter.post('/:tripId/destinations', postTripDestination);
tripRouter.put('/:tripId/destinations/order', putDestinationOrder);
tripRouter.get('/:tripId/route-suggestion', getTripRouteSuggestion);
tripRouter.delete('/:tripId/destinations/:destinationId', removeTripDestinationById);

// Day-by-day itinerary (§7.6) and stop photos (§7.7)
tripRouter.post('/:tripId/stops', postStop);
tripRouter.patch('/:tripId/stops/:stopId', patchStop);
tripRouter.delete('/:tripId/stops/:stopId', removeStop);
tripRouter.put('/:tripId/days/:dayNumber/order', putDayOrder);
tripRouter.post('/:tripId/stops/:stopId/photos', rawImage, postStopPhoto);
tripRouter.get('/:tripId/stops/:stopId/photos/:photoId', getStopPhotoFile);
tripRouter.delete('/:tripId/stops/:stopId/photos/:photoId', removeStopPhoto);

// Members, invitations (§7.8) and the public share link (§7.9)
tripRouter.get('/:tripId/members', getTripMembers);
tripRouter.patch('/:tripId/members/:userId', patchMember);
tripRouter.delete('/:tripId/members/:userId', deleteMember);
tripRouter.post('/:tripId/leave', postLeave);
tripRouter.post('/:tripId/invitations', postInvitation);
tripRouter.delete('/:tripId/invitations/:invitationId', deleteInvitation);
// Invitation links (§7.13): anyone with the link joins with its role; preview/accept are under /invitations.
tripRouter.post('/:tripId/invite-links', invitationCreateRateLimit, postInviteLink);
tripRouter.get('/:tripId/invite-links', getInviteLinks);
tripRouter.delete('/:tripId/invite-links/:invitationId', deleteInviteLink);
tripRouter.get('/:tripId/share-link', getShareLink);
tripRouter.post('/:tripId/share-link', postShareLink);
tripRouter.delete('/:tripId/share-link', deleteShareLink);

// Triply AI inside a trip: chat (any member; proposals for owners and editors) and applying a
// reviewed proposal (owner or editor, re-checked at apply time).
tripRouter.post('/:tripId/ai/chat', aiRateLimit, postTripChat);
// A complete itinerary for the trip (owner or editor), applied through the same proposal route.
tripRouter.post('/:tripId/ai/itinerary', aiRateLimit, postTripItinerary);
tripRouter.post('/:tripId/ai/proposals/:proposalId/apply', postApplyTripProposal);

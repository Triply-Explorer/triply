import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import {
  type CitySuggestions,
  type ItineraryPreview,
  applyItinerary,
  generateItinerary,
  suggestCities,
} from '../services/ai/itineraryPlanner.service.js';
import {
  type ChatAnswer,
  type TripItinerary,
  applyTripProposal,
  chatAboutTrip,
  planTripItinerary,
} from '../services/ai/tripAssistant.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Trip, TripDetail } from '../types/trip.js';
import {
  applyEditBodySchema,
  applyItineraryBodySchema,
  chatBodySchema,
  citySuggestionsBodySchema,
  generateItineraryBodySchema,
  proposalParamsSchema,
  tripItineraryBodySchema,
  tripProposalParamsSchema,
} from '../validators/ai.validators.js';
import { tripParamsSchema } from '../validators/trip.validators.js';
import { parseOrThrow } from '../validators/validate.js';

const PATH_ERROR = 'Invalid path parameters';
const BODY_ERROR = 'Invalid request body';

/** POST /ai/city-suggestions: cities for a country-only trip (nothing is saved). */
export async function postCitySuggestions(req: Request, res: Response<ApiDataResponse<CitySuggestions>>): Promise<void> {
  const body = parseOrThrow(citySuggestionsBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await suggestCities(body) });
}

/** POST /ai/itineraries: a day-by-day preview (nothing is saved until it is applied). */
export async function postItinerary(req: Request, res: Response<ApiDataResponse<ItineraryPreview>>): Promise<void> {
  const body = parseOrThrow(generateItineraryBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await generateItinerary(authOf(res).userId, body) });
}

/** POST /ai/itineraries/:proposalId/apply: saves the preview as a new trip (idempotent). */
export async function postApplyItinerary(req: Request, res: Response<ApiDataResponse<Trip>>): Promise<void> {
  const { proposalId } = parseOrThrow(proposalParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(applyItineraryBodySchema, req.body, BODY_ERROR);
  res.status(201).json({ success: true, data: await applyItinerary(authOf(res).userId, proposalId, body) });
}

/** POST /trips/:tripId/ai/chat: Triply AI's answer and, for editors, a proposal to review. */
export async function postTripChat(req: Request, res: Response<ApiDataResponse<ChatAnswer>>): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(chatBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await chatAboutTrip(authOf(res).userId, tripId, body) });
}

/**
 * POST /trips/:tripId/ai/itinerary: a complete day-by-day plan for a saved trip (owner or
 * editor), as a proposal applied like a chat proposal. Nothing is saved here.
 */
export async function postTripItinerary(req: Request, res: Response<ApiDataResponse<TripItinerary>>): Promise<void> {
  const { tripId } = parseOrThrow(tripParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(tripItineraryBodySchema, req.body, BODY_ERROR);
  res.status(200).json({ success: true, data: await planTripItinerary(authOf(res).userId, tripId, body) });
}

/** POST /trips/:tripId/ai/proposals/:proposalId/apply: applies a reviewed proposal (owner or editor). */
export async function postApplyTripProposal(req: Request, res: Response<ApiDataResponse<TripDetail>>): Promise<void> {
  const { tripId, proposalId } = parseOrThrow(tripProposalParamsSchema, req.params, PATH_ERROR);
  const body = parseOrThrow(applyEditBodySchema, req.body, BODY_ERROR);
  const trip = await applyTripProposal(authOf(res).userId, tripId, proposalId, body.confirmRemovals === true);
  res.status(200).json({ success: true, data: trip });
}

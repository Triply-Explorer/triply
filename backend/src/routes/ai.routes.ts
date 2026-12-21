import { Router } from 'express';
import { postApplyItinerary, postCitySuggestions, postItinerary } from '../controllers/ai.controller.js';
import { aiRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

/**
 * Triply AI planning (signed-in only). Calls that reach the model are rate limited per user;
 * applying a stored proposal does not call the model and is not.
 */
export const aiRouter = Router();

aiRouter.use(requireAuth);
aiRouter.post('/city-suggestions', aiRateLimit, postCitySuggestions);
aiRouter.post('/itineraries', aiRateLimit, postItinerary);
aiRouter.post('/itineraries/:proposalId/apply', postApplyItinerary);

import { Router } from 'express';
import { getPlaceSearch } from '../controllers/placeSearch.controller.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

/** Place search for trip stops (§7.11). Signed-in only and rate limited: it spends the Geoapify quota. */
export const placeRouter = Router();

placeRouter.get('/search', createRateLimiter(300), requireAuth, getPlaceSearch);

import { Router } from 'express';
import { aiRouter } from './ai.routes.js';
import { authRouter } from './auth.routes.js';
import { countryRouter } from './country.routes.js';
import { currencyRouter } from './currency.routes.js';
import { destinationRouter } from './destination.routes.js';
import { favoriteRouter } from './favorite.routes.js';
import { healthRouter } from './health.routes.js';
import { invitationRouter } from './invitation.routes.js';
import { placeRouter } from './place.routes.js';
import { sharedRouter } from './shared.routes.js';
import { tripRouter } from './trip.routes.js';
import { userRouter } from './user.routes.js';

/** All version 1 routes, mounted under /api/v1 in app.ts. */
export const v1Router = Router();

v1Router.use('/health', healthRouter);
v1Router.use('/destinations', destinationRouter);
v1Router.use('/countries', countryRouter);
v1Router.use('/currencies', currencyRouter);
// Read-only trips behind a share link: the token is the key, no account (§7.9).
v1Router.use('/shared', sharedRouter);
v1Router.use('/places', placeRouter);
// Personal resources: Bearer access token required (requireAuth). Everything above is public.
v1Router.use('/auth', authRouter);
v1Router.use('/users', userRouter);
v1Router.use('/favorites', favoriteRouter);
v1Router.use('/trips', tripRouter);
// Triply AI planning (§7.14): signed-in only, rate limited per user.
v1Router.use('/ai', aiRouter);
// Invitation links (§7.13): preview is public, accept needs a Bearer token; both rate limited.
v1Router.use('/invitations', invitationRouter);

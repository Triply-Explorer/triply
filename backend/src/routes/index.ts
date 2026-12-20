import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import { countryRouter } from './country.routes.js';
import { currencyRouter } from './currency.routes.js';
import { destinationRouter } from './destination.routes.js';
import { favoriteRouter } from './favorite.routes.js';
import { healthRouter } from './health.routes.js';
import { invitationRouter } from './invitation.routes.js';
import { tripRouter } from './trip.routes.js';
import { userRouter } from './user.routes.js';

/** All version 1 routes, mounted under /api/v1 in app.ts. */
export const v1Router = Router();

v1Router.use('/health', healthRouter);
v1Router.use('/destinations', destinationRouter);
v1Router.use('/countries', countryRouter);
v1Router.use('/currencies', currencyRouter);
// Personal resources: Bearer access token required (requireAuth). Everything above is public.
v1Router.use('/auth', authRouter);
v1Router.use('/users', userRouter);
v1Router.use('/favorites', favoriteRouter);
v1Router.use('/trips', tripRouter);
// Preview is public, accept needs a Bearer token; both are rate limited.
v1Router.use('/invitations', invitationRouter);

import { Router } from 'express';
import { login, logout, logoutAll, refresh, register } from '../controllers/auth.controller.js';
import { requireTrustedOrigin } from '../middleware/csrf.js';
import { credentialsRateLimit, sessionRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

/** Every /auth route sets or reads the refresh cookie, so every one is CSRF-checked. */
export const authRouter = Router();

authRouter.use(requireTrustedOrigin);
authRouter.post('/register', credentialsRateLimit, register);
authRouter.post('/login', credentialsRateLimit, login);
authRouter.post('/refresh', sessionRateLimit, refresh);
authRouter.post('/logout', sessionRateLimit, logout);
authRouter.post('/logout-all', sessionRateLimit, requireAuth, logoutAll);

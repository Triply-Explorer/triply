import { Router } from 'express';
import { getMe, patchMe, patchPassword } from '../controllers/user.controller.js';
import { passwordRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const userRouter = Router();

userRouter.get('/me', requireAuth, getMe);
userRouter.patch('/me', requireAuth, patchMe);
userRouter.patch('/me/password', passwordRateLimit, requireAuth, patchPassword);

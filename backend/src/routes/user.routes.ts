import { Router } from 'express';
import { deleteStamp, getMyPassport, putStamp } from '../controllers/passport.controller.js';
import { getMe, patchMe, patchPassword } from '../controllers/user.controller.js';
import { passwordRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const userRouter = Router();

userRouter.get('/me', requireAuth, getMe);
userRouter.patch('/me', requireAuth, patchMe);
userRouter.patch('/me/password', passwordRateLimit, requireAuth, patchPassword);
userRouter.get('/me/passport', requireAuth, getMyPassport);
userRouter.put('/me/passport/:countryCode', requireAuth, putStamp);
userRouter.delete('/me/passport/:countryCode', requireAuth, deleteStamp);

import { Router } from 'express';
import { postInvitationAccept, postInvitationPreview } from '../controllers/tripSharing.controller.js';
import { invitationTokenRateLimit } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';

/**
 * Trip invitation links (api-contract §7.6). The token is sent in the JSON body, never in the
 * URL, so it stays out of access logs, browser history and Referer headers. Both endpoints
 * share one per-IP limit against token guessing; it runs before authentication.
 */
export const invitationRouter = Router();

invitationRouter.use(invitationTokenRateLimit);
invitationRouter.post('/preview', postInvitationPreview);
invitationRouter.post('/accept', requireAuth, postInvitationAccept);

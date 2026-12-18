import { Router } from 'express';
import { getShared, getSharedPdf, getSharedPhotoFile } from '../controllers/shared.controller.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

/**
 * Public, read-only views of a shared trip (§7.9). No account; the token in the path is the
 * only key. Responses are never cached (a turned-off link must stop working at once), and
 * requests per IP are limited so tokens cannot be guessed at speed.
 */
export const sharedRouter = Router();

sharedRouter.use(createRateLimiter(600));
sharedRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
sharedRouter.get('/:token', getShared);
sharedRouter.get('/:token/pdf', getSharedPdf);
sharedRouter.get('/:token/photos/:photoId', getSharedPhotoFile);

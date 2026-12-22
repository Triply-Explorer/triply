import express, { type Request, type Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import { MAX_PHOTO_BYTES, PHOTO_CONTENT_TYPES, readUpload } from '../services/photo.service.js';
import {
  getPostcardPhoto,
  listPostcards,
  removePostcardPhoto,
  savePostcard,
  savePostcardPhoto,
} from '../services/postcard.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Postcard } from '../types/postcard.js';
import { AppError } from '../utils/AppError.js';
import { normalizeCountryCode } from '../validators/passport.validators.js';
import { postcardBodySchema } from '../validators/postcard.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { sendPhoto } from './itinerary.controller.js';

/** The photo upload is the raw image, like stop photos (other content types → 415). */
export const postcardPhotoBody = express.raw({ type: [...PHOTO_CONTENT_TYPES], limit: MAX_PHOTO_BYTES });

function countryCodeOf(req: Request<{ countryCode: string }>): string {
  const code = normalizeCountryCode(req.params.countryCode);
  if (code === null) throw new AppError('Country not found', 404, 'COUNTRY_NOT_FOUND');
  return code;
}

/** GET /users/me/postcards: the user's postcards for stamped countries. */
export async function getMyPostcards(_req: Request, res: Response<ApiDataResponse<Postcard[]>>): Promise<void> {
  res.status(200).json({ success: true, data: await listPostcards(authOf(res).userId) });
}

/** PUT /users/me/postcards/:countryCode: 201 written, 200 rewritten; 409 if not stamped. */
export async function putPostcard(req: Request<{ countryCode: string }>, res: Response<ApiDataResponse<Postcard>>): Promise<void> {
  const code = countryCodeOf(req);
  const { note } = parseOrThrow(postcardBodySchema, req.body, 'Invalid request body');
  const { postcard, created } = await savePostcard(authOf(res).userId, code, note);
  res.status(created ? 201 : 200).json({ success: true, data: postcard });
}

/** POST /users/me/postcards/:countryCode/photo: the raw image; replaces any earlier photo. */
export async function postPostcardPhoto(req: Request<{ countryCode: string }>, res: Response<ApiDataResponse<Postcard>>): Promise<void> {
  const code = countryCodeOf(req);
  const file = readUpload(req.body);
  res.status(200).json({ success: true, data: await savePostcardPhoto(authOf(res).userId, code, file) });
}

/** GET /users/me/postcards/:countryCode/photo */
export async function getPostcardPhotoFile(req: Request<{ countryCode: string }>, res: Response): Promise<void> {
  const photo = await getPostcardPhoto(authOf(res).userId, countryCodeOf(req));
  res.set('Cache-Control', 'private, no-store');
  sendPhoto(res, photo);
}

/** DELETE /users/me/postcards/:countryCode/photo: the postcard without its photo. */
export async function deletePostcardPhoto(req: Request<{ countryCode: string }>, res: Response<ApiDataResponse<Postcard>>): Promise<void> {
  res.status(200).json({ success: true, data: await removePostcardPhoto(authOf(res).userId, countryCodeOf(req)) });
}

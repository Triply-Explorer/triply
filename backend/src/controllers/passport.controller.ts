import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import { getPassport, removeStamp, stampCountry } from '../services/passport.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Passport } from '../types/passport.js';
import { AppError } from '../utils/AppError.js';
import { normalizeCountryCode, stampBodySchema } from '../validators/passport.validators.js';
import { parseOrThrow } from '../validators/validate.js';

function countryCodeOf(req: Request<{ countryCode: string }>): string {
  const code = normalizeCountryCode(req.params.countryCode);
  if (code === null) throw new AppError('Country not found', 404, 'COUNTRY_NOT_FOUND');
  return code;
}

/** GET /users/me/passport: stamps (oldest first) and scratch-map statistics. */
export async function getMyPassport(_req: Request, res: Response<ApiDataResponse<Passport>>): Promise<void> {
  res.status(200).json({ success: true, data: await getPassport(authOf(res).userId) });
}

/** PUT /users/me/passport/:countryCode: 201 stamped, 200 already stamped; data = the passport. */
export async function putStamp(req: Request<{ countryCode: string }>, res: Response<ApiDataResponse<Passport>>): Promise<void> {
  const code = countryCodeOf(req);
  const body = parseOrThrow(stampBodySchema, req.body, 'Invalid request body');
  const { userId } = authOf(res);
  const { created } = await stampCountry(userId, code, body.firstVisitedOn);
  res.status(created ? 201 : 200).json({ success: true, data: await getPassport(userId) });
}

/** DELETE /users/me/passport/:countryCode: 204, also when it was not stamped. */
export async function deleteStamp(req: Request<{ countryCode: string }>, res: Response): Promise<void> {
  await removeStamp(authOf(res).userId, countryCodeOf(req));
  res.status(204).end();
}

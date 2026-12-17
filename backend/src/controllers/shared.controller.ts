import type { Request, Response } from 'express';
import { sharedTripPdf } from '../services/pdfExport.service.js';
import { getSharedPhoto, getSharedTrip } from '../services/share.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { SharedTrip } from '../types/collaboration.js';
import { sharedPhotoParamsSchema } from '../validators/collaboration.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { sendPdf, sendPhoto } from './itinerary.controller.js';

/** The token is checked by the service: a malformed one is simply an unknown link (404). */
const tokenOf = (req: Request) => String(req.params['token'] ?? '');

export async function getShared(req: Request, res: Response<ApiDataResponse<SharedTrip>>): Promise<void> {
  res.status(200).json({ success: true, data: await getSharedTrip(tokenOf(req)) });
}

export async function getSharedPhotoFile(req: Request, res: Response): Promise<void> {
  const { photoId } = parseOrThrow(sharedPhotoParamsSchema, req.params, 'Invalid path parameters');
  sendPhoto(res, await getSharedPhoto(tokenOf(req), photoId));
}

export async function getSharedPdf(req: Request, res: Response): Promise<void> {
  sendPdf(res, await sharedTripPdf(tokenOf(req)));
}

import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import {
  acceptInvitation,
  createInvitation,
  leaveTrip,
  listInvitations,
  listMembers,
  previewInvitation,
  removeMember,
  revokeInvitation,
} from '../services/tripSharing.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Trip } from '../types/trip.js';
import type { CreatedTripInvitation, InvitationPreview, TripInvitation, TripMember } from '../types/tripSharing.js';
import { tripParamsSchema } from '../validators/trip.validators.js';
import {
  createInvitationBodySchema,
  invitationParamsSchema,
  invitationTokenBodySchema,
  memberParamsSchema,
} from '../validators/tripSharing.validators.js';
import { parseOrThrow } from '../validators/validate.js';

type TripParams = { tripId: string };
const tripIdOf = (req: Request<TripParams>) => parseOrThrow(tripParamsSchema, req.params, 'Invalid path parameters').tripId;

export async function postInvitation(
  req: Request<TripParams>,
  res: Response<ApiDataResponse<CreatedTripInvitation> & { message: string }>,
): Promise<void> {
  const tripId = tripIdOf(req);
  const body = parseOrThrow(createInvitationBodySchema, req.body, 'Invalid request body');
  const invitation = await createInvitation(authOf(res).userId, tripId, body);
  res.status(201).json({ success: true, message: 'Invitation created', data: invitation });
}

export async function getInvitations(req: Request<TripParams>, res: Response<ApiDataResponse<TripInvitation[]>>): Promise<void> {
  const tripId = tripIdOf(req);
  res.status(200).json({ success: true, data: await listInvitations(authOf(res).userId, tripId) });
}

export async function deleteInvitation(req: Request<{ tripId: string; invitationId: string }>, res: Response): Promise<void> {
  const { tripId, invitationId } = parseOrThrow(invitationParamsSchema, req.params, 'Invalid path parameters');
  await revokeInvitation(authOf(res).userId, tripId, invitationId);
  res.status(204).end();
}

export async function getMembers(req: Request<TripParams>, res: Response<ApiDataResponse<TripMember[]>>): Promise<void> {
  const tripId = tripIdOf(req);
  res.status(200).json({ success: true, data: await listMembers(authOf(res).userId, tripId) });
}

export async function deleteMember(req: Request<{ tripId: string; userId: string }>, res: Response): Promise<void> {
  const { tripId, userId } = parseOrThrow(memberParamsSchema, req.params, 'Invalid path parameters');
  await removeMember(authOf(res).userId, tripId, userId);
  res.status(204).end();
}

export async function postLeave(req: Request<TripParams>, res: Response): Promise<void> {
  const tripId = tripIdOf(req);
  await leaveTrip(authOf(res).userId, tripId);
  res.status(204).end();
}

/** Public: the holder of a pending invitation link sees where it leads. Never cached. */
export async function postInvitationPreview(req: Request, res: Response<ApiDataResponse<InvitationPreview>>): Promise<void> {
  res.set('Cache-Control', 'no-store');
  const { token } = parseOrThrow(invitationTokenBodySchema, req.body, 'Invalid request body');
  res.status(200).json({ success: true, data: await previewInvitation(token) });
}

export async function postInvitationAccept(req: Request, res: Response<ApiDataResponse<Trip> & { message: string }>): Promise<void> {
  const { token } = parseOrThrow(invitationTokenBodySchema, req.body, 'Invalid request body');
  const trip = await acceptInvitation(authOf(res).userId, token);
  res.status(200).json({ success: true, message: 'You joined the trip', data: trip });
}

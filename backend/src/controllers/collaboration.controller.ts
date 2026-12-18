import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import {
  changeMemberRole,
  getMembers,
  inviteToTrip,
  listMyInvitations,
  removeMember,
  respondToInvitation,
  revokeInvitation,
} from '../services/collaboration.service.js';
import { createShareLink, getShareLinkStatus, revokeShareLink } from '../services/share.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type {
  CreatedShareLink,
  MyInvitation,
  ShareLinkStatus,
  TripInvitationDto,
  TripMembers,
} from '../types/collaboration.js';
import {
  invitationParamsSchema,
  inviteBodySchema,
  memberParamsSchema,
  memberRoleBodySchema,
  tripInvitationParamsSchema,
} from '../validators/collaboration.validators.js';
import { tripParamsSchema } from '../validators/trip.validators.js';
import { parseOrThrow } from '../validators/validate.js';

const PATH_ERROR = 'Invalid path parameters';
const BODY_ERROR = 'Invalid request body';
const tripIdOf = (req: Request) => parseOrThrow(tripParamsSchema, req.params, PATH_ERROR).tripId;

export async function getTripMembers(req: Request, res: Response<ApiDataResponse<TripMembers>>): Promise<void> {
  res.status(200).json({ success: true, data: await getMembers(authOf(res).userId, tripIdOf(req)) });
}

export async function postInvitation(
  req: Request,
  res: Response<ApiDataResponse<TripInvitationDto> & { message: string }>,
): Promise<void> {
  const tripId = tripIdOf(req);
  const body = parseOrThrow(inviteBodySchema, req.body, BODY_ERROR);
  const invitation = await inviteToTrip(authOf(res).userId, tripId, body);
  res.status(201).json({ success: true, message: 'Invitation created', data: invitation });
}

export async function deleteInvitation(req: Request, res: Response): Promise<void> {
  const { tripId, invitationId } = parseOrThrow(tripInvitationParamsSchema, req.params, PATH_ERROR);
  await revokeInvitation(authOf(res).userId, tripId, invitationId);
  res.status(204).end();
}

export async function patchMember(req: Request, res: Response): Promise<void> {
  const { tripId, userId } = parseOrThrow(memberParamsSchema, req.params, PATH_ERROR);
  const { role } = parseOrThrow(memberRoleBodySchema, req.body, BODY_ERROR);
  await changeMemberRole(authOf(res).userId, tripId, userId, role);
  res.status(204).end();
}

export async function deleteMember(req: Request, res: Response): Promise<void> {
  const { tripId, userId } = parseOrThrow(memberParamsSchema, req.params, PATH_ERROR);
  await removeMember(authOf(res).userId, tripId, userId);
  res.status(204).end();
}

export async function getShareLink(req: Request, res: Response<ApiDataResponse<ShareLinkStatus>>): Promise<void> {
  res.status(200).json({ success: true, data: await getShareLinkStatus(authOf(res).userId, tripIdOf(req)) });
}

export async function postShareLink(
  req: Request,
  res: Response<ApiDataResponse<CreatedShareLink> & { message: string }>,
): Promise<void> {
  const link = await createShareLink(authOf(res).userId, tripIdOf(req));
  res.status(201).json({ success: true, message: 'Share link created', data: link });
}

export async function deleteShareLink(req: Request, res: Response): Promise<void> {
  await revokeShareLink(authOf(res).userId, tripIdOf(req));
  res.status(204).end();
}

/** GET /users/me/invitations */
export async function getMyInvitations(_req: Request, res: Response<ApiDataResponse<MyInvitation[]>>): Promise<void> {
  res.status(200).json({ success: true, data: await listMyInvitations(authOf(res).userId) });
}

/** POST /users/me/invitations/:invitationId/accept and /decline */
export function respondInvitation(accept: boolean) {
  return async (req: Request, res: Response<ApiDataResponse<{ tripId: string }>>): Promise<void> => {
    const { invitationId } = parseOrThrow(invitationParamsSchema, req.params, PATH_ERROR);
    res.status(200).json({ success: true, data: await respondToInvitation(authOf(res).userId, invitationId, accept) });
  };
}

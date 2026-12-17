import type { Request, Response } from 'express';
import { clearRefreshCookie } from '../auth/cookies.js';
import { authOf } from '../middleware/requireAuth.js';
import { changePassword, deleteAccount } from '../services/auth.service.js';
import { getProfile, updateProfile } from '../services/user.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { UserProfile } from '../types/auth.js';
import { changePasswordBodySchema, updateProfileBodySchema } from '../validators/auth.validators.js';
import { deleteAccountBodySchema } from '../validators/collaboration.validators.js';
import { parseOrThrow } from '../validators/validate.js';

export async function getMe(_req: Request, res: Response<ApiDataResponse<UserProfile>>): Promise<void> {
  res.status(200).json({ success: true, data: await getProfile(authOf(res).userId) });
}

export async function patchMe(req: Request, res: Response<ApiDataResponse<UserProfile>>): Promise<void> {
  const changes = parseOrThrow(updateProfileBodySchema, req.body, 'Invalid request body');
  res.status(200).json({ success: true, data: await updateProfile(authOf(res).userId, changes) });
}

/** Every session ends, including this one: the client signs in again with the new password. */
export async function patchPassword(req: Request, res: Response): Promise<void> {
  const body = parseOrThrow(changePasswordBodySchema, req.body, 'Invalid request body');
  await changePassword(authOf(res).userId, body.currentPassword, body.newPassword);
  clearRefreshCookie(res);
  res.status(204).end();
}

/** DELETE /users/me: deletes the account and everything personal; the password confirms it. */
export async function deleteMe(req: Request, res: Response): Promise<void> {
  const { password } = parseOrThrow(deleteAccountBodySchema, req.body, 'Invalid request body');
  await deleteAccount(authOf(res).userId, password);
  clearRefreshCookie(res);
  res.status(204).end();
}

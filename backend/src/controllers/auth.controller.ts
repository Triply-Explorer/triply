import type { Request, Response } from 'express';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from '../auth/cookies.js';
import { authOf } from '../middleware/requireAuth.js';
import * as authService from '../services/auth.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { AuthSession } from '../types/auth.js';
import { loginBodySchema, registerBodySchema } from '../validators/auth.validators.js';
import { parseOrThrow } from '../validators/validate.js';

function sendSession(res: Response<ApiDataResponse<AuthSession>>, status: number, issued: authService.IssuedSession): void {
  setRefreshCookie(res, issued.refreshToken);
  res.set('Cache-Control', 'no-store');
  res.status(status).json({ success: true, data: issued.session });
}

export async function register(req: Request, res: Response<ApiDataResponse<AuthSession>>): Promise<void> {
  const body = parseOrThrow(registerBodySchema, req.body, 'Invalid request body');
  sendSession(res, 201, await authService.register(body.email, body.password, body.displayName));
}

export async function login(req: Request, res: Response<ApiDataResponse<AuthSession>>): Promise<void> {
  const body = parseOrThrow(loginBodySchema, req.body, 'Invalid request body');
  sendSession(res, 200, await authService.login(body.email, body.password));
}

export async function refresh(req: Request, res: Response<ApiDataResponse<AuthSession>>): Promise<void> {
  try {
    sendSession(res, 200, await authService.refresh(readRefreshCookie(req)));
  } catch (error) {
    // A rejected cookie is useless: drop it so the client stops retrying with it.
    clearRefreshCookie(res);
    throw error;
  }
}

export async function logout(req: Request, res: Response): Promise<void> {
  await authService.logout(readRefreshCookie(req));
  clearRefreshCookie(res);
  res.set('Cache-Control', 'no-store');
  res.status(204).end();
}

export async function logoutAll(_req: Request, res: Response): Promise<void> {
  await authService.logoutAll(authOf(res).userId);
  clearRefreshCookie(res);
  res.status(204).end();
}

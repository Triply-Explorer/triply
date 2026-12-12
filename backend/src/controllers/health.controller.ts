import type { Request, Response } from 'express';
import { isDatabaseHealthy } from '../services/database.service.js';
import type { ApiErrorResponse, ApiSuccessResponse, HealthResponse } from '../types/api.js';

export function getHealth(_req: Request, res: Response<HealthResponse>): void {
  res.status(200).json({
    success: true,
    message: 'Triply API is running',
    timestamp: new Date().toISOString(),
  });
}

export async function getDatabaseHealth(
  _req: Request,
  res: Response<ApiSuccessResponse<{ status: 'connected' }> | ApiErrorResponse>,
): Promise<void> {
  if (await isDatabaseHealthy()) {
    res.status(200).json({
      success: true,
      message: 'Database connection is healthy',
      data: { status: 'connected' },
    });
    return;
  }

  res.status(503).json({
    success: false,
    message: 'Database connection unavailable',
    code: 'DATABASE_UNAVAILABLE',
  });
}

import type { ErrorCode, ErrorDetail } from '../utils/AppError.js';

export interface ApiSuccessResponse<T = undefined> {
  success: true;
  message: string;
  data?: T;
}

/** Read endpoints: no message, `data` always present, optional `meta` (api-contract §2). */
export interface ApiDataResponse<T, M = undefined> {
  success: true;
  data: T;
  meta?: M;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code: ErrorCode;
  details?: ErrorDetail[];
  stack?: string;
}

export interface HealthResponse {
  success: true;
  message: string;
  timestamp: string;
}

import type { Response } from 'express';

export interface ApiResponse<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}

export interface ApiErrorResponse {
  error: ApiError;
}

export function success<T>(res: Response, data: T, statusCode = 200, meta?: Record<string, unknown>): Response {
  const response: ApiResponse<T> = { data };
  if (meta) response.meta = meta;
  return res.status(statusCode).json(response);
}

export function error(res: Response, code: string, message: string, statusCode = 500, details?: unknown): Response {
  const requestId = (res.req as { requestId?: string })?.requestId || 'unknown';
  const response: ApiErrorResponse = {
    error: {
      code,
      message,
      details,
      requestId,
    },
  };
  return res.status(statusCode).json(response);
}

export function validationError(res: Response, details: unknown, _requestId?: string): Response {
  return error(res, 'VALIDATION_ERROR', 'Request validation failed', 400, details);
}

export function notFoundError(res: Response, message = 'Resource not found', _requestId?: string): Response {
  return error(res, 'NOT_FOUND', message, 404);
}

export function unauthorizedError(res: Response, message = 'Unauthorized', _requestId?: string): Response {
  return error(res, 'UNAUTHORIZED', message, 401);
}

export function forbiddenError(res: Response, message = 'Forbidden', _requestId?: string): Response {
  return error(res, 'FORBIDDEN', message, 403);
}

export function conflictError(res: Response, message = 'Resource conflict', _requestId?: string): Response {
  return error(res, 'CONFLICT', message, 409);
}

export function rateLimitedError(res: Response, message = 'Too many requests', _requestId?: string): Response {
  return error(res, 'RATE_LIMITED', message, 429);
}
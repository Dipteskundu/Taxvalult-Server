import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import { logger } from '../config/logger.js';

/** 404 fallback for unmatched routes. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound(`Route ${req.method} ${req.path} not found`));
}

/**
 * Central error handler. Known ApiError statuses are returned verbatim;
 * everything else becomes a generic 500 without leaking internals.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    if (err.status >= 500) {
      logger.error({ err, reqId: req.id }, err.message);
    }
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }

  // express.json() parse errors
  const maybeBodyError = err as { type?: string; status?: number; message?: string };
  if (maybeBodyError?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'bad_request', message: 'Malformed JSON body' } });
    return;
  }

  logger.error({ err, reqId: req.id }, 'unhandled error');
  res.status(500).json({
    error: { code: 'internal_error', message: 'Something went wrong. Please try again.' },
  });
}

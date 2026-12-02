import type { NextFunction, Request, Response } from 'express';
import type { z, ZodType } from 'zod';
import { ApiError } from '../utils/errors.js';
/**
 * Validates req.body against a Zod schema and replaces it with the parsed
 * value (unknown keys are stripped). Failures become a 400 with issue details.
 */
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(ApiError.badRequest('Validation failed', formatIssues(result.error)));
      return;
    }
    req.body = result.data;
    next();
  };
}

/**
 * Validates req.query. Express query objects are getters in newer versions,
 * so the parsed value is stored on `req.validatedQuery` for handlers to read.
 */
export function validateQuery<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(ApiError.badRequest('Validation failed', formatIssues(result.error)));
      return;
    }
    (req as Request & { validatedQuery?: unknown }).validatedQuery = result.data;
    next();
  };
}

/** Read the value produced by validateQuery with type safety. */
export function validatedQuery<T>(req: Request): T {
  return (req as Request & { validatedQuery?: T }).validatedQuery as T;
}

export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

import type { Request, Response } from 'express';
import { ApiError } from '../../utils/errors.js';
import * as service from './service.js';
import type { AskRequest } from './schema.js';

function actor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/** POST /api/v1/ask - cited Q&A over the vault (FR-QA-01..08). */
export async function ask(req: Request, res: Response): Promise<void> {
  res.json(await service.answer(actor(req), req.body as AskRequest, req.ip ?? null));
}

import type { Request, Response } from 'express';
import { ApiError } from '../../utils/errors.js';
import { validatedQuery } from '../../middleware/validate.js';
import * as service from './service.js';
import type { SearchQuery } from './schema.js';

/**
 * GET /api/v1/search (FR-SEARCH-01/02/04/05). Any signed-in member of the
 * tenant may search; the repository enforces tenant isolation and RBAC is
 * applied through the shared requireAuth middleware.
 */
export async function search(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const query = validatedQuery<SearchQuery>(req);
  const result = await service.search(user.tenantId, user.id, query);
  res.json(result);
}

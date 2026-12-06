import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateQuery } from '../../middleware/validate.js';
import { search } from './controller.js';
import { searchQuerySchema } from './schema.js';

export const searchRouter = Router();
searchRouter.get('/', requireAuth, validateQuery(searchQuerySchema), search);

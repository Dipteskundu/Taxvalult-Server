import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { ask } from './controller.js';
import { askRequestSchema } from './schema.js';

export const askRouter = Router();

askRouter.post('/', requireAuth, validateBody(askRequestSchema), ask);
askRouter.get('/health', requireAuth, (_req, res) => {
  res.json({ status: 'ok' });
});

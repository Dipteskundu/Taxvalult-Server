import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { options } from './controller.js';

export const metaRouter = Router();
metaRouter.get('/options', requireAuth, options);

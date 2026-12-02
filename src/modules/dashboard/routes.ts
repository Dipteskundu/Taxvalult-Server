import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { summary } from './controller.js';

export const dashboardRouter = Router();
dashboardRouter.get('/summary', requireAuth, summary);

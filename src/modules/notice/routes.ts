import { Router, Request, Response } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import {
  createNoticeController,
  getAnalysisController,
  assignItemController,
} from './controller.js';

const router = Router();

// Create notice (FR-NOTICE-01)
router.post('/', requireAuth, createNoticeController);

// Get notice analysis (FR-NOTICE-03/04/05/06)
router.get('/analysis', requireAuth, getAnalysisController);

// Assign notice item (FR-NOTICE-04)
router.post('/items', requireAuth, assignItemController);

export { router };

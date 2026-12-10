import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import {
  assignChecklistItemSchema,
  confirmItemsSchema,
  createDocumentNoticeSchema,
  createPasteNoticeSchema,
  listNoticesQuerySchema,
} from './schema.js';
import {
  assignItem,
  buildChecklist,
  confirmItems,
  coverSummary,
  createFromDocument,
  createPaste,
  extract,
  getNotice,
  listNotices,
  responseIndex,
  responseIndexCsv,
} from './controller.js';

export const noticeRouter = Router();

// Notice assistant (FR-NOTICE-01..06). Tenant-scoped; every mutation is audited.
noticeRouter.get('/', requireAuth, validateQuery(listNoticesQuerySchema), listNotices);
noticeRouter.post('/', requireAuth, validateBody(createPasteNoticeSchema), createPaste);
noticeRouter.post('/from-document', requireAuth, validateBody(createDocumentNoticeSchema), createFromDocument);
noticeRouter.get('/:id', requireAuth, getNotice);
noticeRouter.post('/:id/extract', requireAuth, extract);
noticeRouter.patch('/:id/items', requireAuth, validateBody(confirmItemsSchema), confirmItems);
noticeRouter.post('/:id/checklist/build', requireAuth, buildChecklist);
noticeRouter.patch(
  '/:id/checklist/:itemId',
  requireAuth,
  validateBody(assignChecklistItemSchema),
  assignItem,
);
noticeRouter.get('/:id/response-index', requireAuth, responseIndex);
noticeRouter.get('/:id/response-index.csv', requireAuth, responseIndexCsv);
noticeRouter.post('/:id/cover-summary', requireAuth, coverSummary);

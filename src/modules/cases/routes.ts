import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import {
  createCase,
  getCase,
  linkDocuments,
  listCases,
  unlinkDocument,
  updateCase,
} from './controller.js';
import {
  createCaseSchema,
  linkDocumentsSchema,
  listCasesQuerySchema,
  updateCaseSchema,
} from './schema.js';

export const casesRouter = Router();

casesRouter.get('/', requireAuth, validateQuery(listCasesQuerySchema), listCases);
casesRouter.post('/', requireAuth, validateBody(createCaseSchema), createCase);
casesRouter.get('/:id', requireAuth, getCase);
casesRouter.patch('/:id', requireAuth, validateBody(updateCaseSchema), updateCase);
casesRouter.post(
  '/:id/documents',
  requireAuth,
  validateBody(linkDocumentsSchema),
  linkDocuments,
);
casesRouter.delete('/:id/documents/:documentId', requireAuth, unlinkDocument);

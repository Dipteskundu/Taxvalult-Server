import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { uploadLimiter } from '../../middleware/rateLimit.js';
import {
  addDocumentVersion,
  deleteDocument,
  getDocument,
  listDocuments,
  purgeDocument,
  restoreDocument,
  retryDocument,
  signedUrl,
  streamFile,
  updateDocument,
  uploadDocuments,
} from './controller.js';
import { listDocumentsQuerySchema, updateDocumentSchema } from './schema.js';

export const documentsRouter = Router();

documentsRouter.get('/', requireAuth, validateQuery(listDocumentsQuerySchema), listDocuments);

// Multipart: validation happens in the controller (content signatures, FR-DOC-03).
documentsRouter.post('/', requireAuth, uploadLimiter, uploadDocuments);
documentsRouter.post(
  '/:id/versions',
  requireAuth,
  uploadLimiter,
  addDocumentVersion,
);

documentsRouter.get('/:id', requireAuth, getDocument);
documentsRouter.patch('/:id', requireAuth, validateBody(updateDocumentSchema), updateDocument);
documentsRouter.delete('/:id', requireAuth, deleteDocument);
documentsRouter.post('/:id/restore', requireAuth, restoreDocument);
documentsRouter.delete('/:id/permanent', requireAuth, purgeDocument);
documentsRouter.post('/:id/retry', requireAuth, retryDocument);

// Signed URL minting requires auth; the file read itself uses the HMAC token.
documentsRouter.get('/:id/signed-url', requireAuth, signedUrl);
documentsRouter.get('/:id/file', streamFile);

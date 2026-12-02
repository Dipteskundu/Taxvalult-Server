import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { validateQuery } from '../../middleware/validate.js';
import { listAuditLogs } from './controller.js';
import { auditLogQuerySchema } from './schema.js';

export const auditLogRouter = Router();
auditLogRouter.get(
  '/',
  requireAuth,
  requireAdmin,
  validateQuery(auditLogQuerySchema),
  listAuditLogs,
);

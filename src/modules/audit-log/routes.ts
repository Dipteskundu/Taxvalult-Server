import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { validateQuery } from '../../middleware/validate.js';
import { listAuditLogs, exportAuditCsv, exportEvidencePackZip } from './controller.js';
import { auditLogQuerySchema, ExportCsvQuery, ExportZipQuery } from './schema.js';

export const auditLogRouter = Router();

auditLogRouter.get(
  '/',
  requireAuth,
  requireAdmin,
  validateQuery(auditLogQuerySchema),
  listAuditLogs,
);

auditLogRouter.get(
  '/export-csv',
  requireAuth,
  requireAdmin,
  validateQuery(ExportCsvQuery),
  exportAuditCsv,
);

auditLogRouter.get(
  '/export-zip',
  requireAuth,
  requireAdmin,
  validateQuery(ExportZipQuery),
  exportEvidencePackZip,
);
import type { Request, Response } from 'express';
import {
  CASE_STATUSES,
  CASE_STATUS_LABELS,
  CONFIDENTIALITY_LEVELS,
  DOCUMENT_STATUSES,
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_TYPES,
  TAX_TYPES,
} from '../../config/tax.js';
import { allowedMimeTypes } from '../../integrations/extract/signature.js';

/**
 * GET /api/v1/meta/options - the shared vocabulary the UI needs to render
 * filters, selects and badges (FR-ADMIN-01 partial, FR-DOC-05).
 *
 * A single endpoint keeps client and server validation in step: the client
 * never hardcodes a list the API would reject.
 */
export async function options(_req: Request, res: Response): Promise<void> {
  res.json({
    taxTypes: TAX_TYPES,
    documentTypes: DOCUMENT_TYPES,
    caseStatuses: CASE_STATUSES.map((value) => ({ value, label: CASE_STATUS_LABELS[value] })),
    documentStatuses: DOCUMENT_STATUSES.map((value) => ({
      value,
      label: DOCUMENT_STATUS_LABELS[value],
    })),
    confidentialityLevels: CONFIDENTIALITY_LEVELS,
    allowedMimeTypes: allowedMimeTypes(),
    limits: {
      maxFileSizeMb: Number(process.env.UPLOAD_MAX_MB ?? 50),
      maxFilesPerUpload: Number(process.env.UPLOAD_MAX_FILES ?? 20),
    },
  });
}

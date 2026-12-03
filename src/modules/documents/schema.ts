import { z } from 'zod';
import {
  CONFIDENTIALITY_LEVELS,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  TAX_TYPES,
} from '../../config/tax.js';

export const listDocumentsQuerySchema = z.object({
  caseId: z.uuid().optional(),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  taxType: z.enum(TAX_TYPES).optional(),
  docType: z.enum(DOCUMENT_TYPES).optional(),
  year: z.coerce.number().int().min(1990).max(2200).optional(),
  tag: z.string().trim().max(60).optional(),
  uploadedBy: z.uuid().optional(),
  /** Title/original-name substring search (full-text over extracted text is Slice B). */
  q: z.string().trim().max(200).optional(),
  createdAfter: z.coerce.date().optional(),
  createdBefore: z.coerce.date().optional(),
  /** Include soft-deleted rows (restore view); default false (FR-DOC-10). */
  includeDeleted: z.coerce.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Metadata fields shared by upload and PATCH (FR-DOC-05). */
const metadataFields = {
  title: z.string().trim().min(1).max(200).optional(),
  docType: z.enum(DOCUMENT_TYPES).nullable().optional(),
  taxType: z.enum(TAX_TYPES).nullable().optional(),
  taxYear: z.coerce
    .number()
    .int()
    .min(1990)
    .max(2200)
    .nullable()
    .optional(),
  counterparty: z.string().trim().max(160).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  confidentiality: z.enum(CONFIDENTIALITY_LEVELS).optional(),
};

/**
 * Multipart fields arrive as strings, so the schema coerces and tolerates
 * empty strings from the form. `metadataJson` is an optional JSON blob the
 * client sends alongside `files[]`.
 */
export const uploadMetadataSchema = z.object({
  ...metadataFields,
  title: metadataFields.title,
  caseId: z.uuid().optional(),
  /** Accept a duplicate hash instead of returning the duplicate warning. */
  allowDuplicate: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
  tags: z
    .union([z.array(z.string().trim().min(1).max(40)), z.string()])
    .transform((v, ctx) => {
      if (Array.isArray(v)) return v.slice(0, 30);
      // comma-separated string from a single input field
      const parts = v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length > 30) {
        ctx.addIssue({ code: 'custom', message: 'At most 30 tags' });
        return z.NEVER;
      }
      return parts;
    })
    .optional(),
  taxYear: z
    .union([z.coerce.number().int().min(1990).max(2200), z.string(), z.null()])
    .transform((v, ctx) => {
      if (v === null || v === '' || v === undefined) return null;
      const n = typeof v === 'number' ? v : Number.parseInt(v, 10);
      if (!Number.isInteger(n) || n < 1990 || n > 2200) {
        ctx.addIssue({ code: 'custom', message: 'Tax year must be between 1990 and 2200' });
        return z.NEVER;
      }
      return n;
    })
    .optional(),
});

export const updateDocumentSchema = z
  .object({
    ...metadataFields,
    title: metadataFields.title,
    taxYear: z.coerce.number().int().min(1990).max(2200).nullable().optional(),
    tags: z
      .array(z.string().trim().min(1).max(40))
      .max(30)
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one field to update',
  });

export type ListDocumentsQuery = z.output<typeof listDocumentsQuerySchema>;
export type UploadMetadata = z.output<typeof uploadMetadataSchema>;
export type UpdateDocumentInput = z.output<typeof updateDocumentSchema>;

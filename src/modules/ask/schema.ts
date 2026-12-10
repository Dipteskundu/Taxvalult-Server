import { z } from 'zod';
import { DOCUMENT_TYPES, TAX_TYPES } from '../../config/tax.js';

/** POST /api/v1/ask body (FR-QA-01): a question plus optional scope filters. */
export const askRequestSchema = z.object({
  q: z.string().trim().min(1, 'Ask a question first.').max(1000),
  caseId: z.string().uuid().optional(),
  year: z.coerce.number().int().min(1990).max(2200).optional(),
  taxType: z.enum(TAX_TYPES).optional(),
  docType: z.enum(DOCUMENT_TYPES).optional(),
});
export type AskRequest = z.output<typeof askRequestSchema>;

/** Standing disclaimer attached to every AI answer (FR-QA-08). */
export const ASK_DISCLAIMER =
  'TaxVault does not provide legal or tax advice. This demo uses synthetic data.';

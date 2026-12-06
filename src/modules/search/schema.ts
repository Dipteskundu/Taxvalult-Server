import { z } from 'zod';
import { DOCUMENT_TYPES, TAX_TYPES } from '../../config/tax.js';

/**
 * GET /api/v1/search query (FR-SEARCH-01/02): one keyword plus the filter
 * row. `q` is required — an empty box is a validation error, not a silent
 * "match everything" query.
 */
export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Enter a search term.').max(300),
  year: z.coerce.number().int().min(1990).max(2200).optional(),
  taxType: z.enum(TAX_TYPES).optional(),
  docType: z.enum(DOCUMENT_TYPES).optional(),
  caseId: z.string().uuid().optional(),
  tag: z.string().trim().min(1).max(60).optional(),
  uploader: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type SearchQuery = z.output<typeof searchQuerySchema>;

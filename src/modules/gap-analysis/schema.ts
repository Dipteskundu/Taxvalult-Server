import { z } from 'zod';
import { TAX_TYPES } from '../../config/tax.js';
import { checklistStatuses } from '../notice/schema.js';

/** Gap analysis API contracts (FR-GAP-01..06). */

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  taxType: z.enum(TAX_TYPES),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(200),
        terms: z.array(z.string().trim().min(1).max(80)).min(1).max(8).default([]),
        required: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(50),
});
export type CreateTemplateInput = z.output<typeof createTemplateSchema>;

export const applyGapSchema = z.object({
  caseId: z.string().uuid(),
  year: z.coerce.number().int().min(1990).max(2200).optional(),
  /** Custom template id; omit for the built-in template of the case's tax type. */
  templateId: z.string().uuid().optional(),
});
export type ApplyGapInput = z.output<typeof applyGapSchema>;

export const setOverrideSchema = z.object({
  caseId: z.string().uuid(),
  itemKey: z.string().trim().min(1).max(300),
  status: z.enum(checklistStatuses),
});
export type SetOverrideInput = z.output<typeof setOverrideSchema>;

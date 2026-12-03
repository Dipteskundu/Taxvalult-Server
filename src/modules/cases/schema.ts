import { z } from 'zod';
import { CASE_STATUSES, TAX_TYPES } from '../../config/tax.js';

/** Shared: a tax year is a plausible 4-digit FY ending year. */
const taxYear = z.coerce
  .number()
  .int()
  .min(1990)
  .max(2200)
  .transform((v) => v);

export const listCasesQuerySchema = z.object({
  status: z.enum(CASE_STATUSES).optional(),
  taxType: z.enum(TAX_TYPES).optional(),
  year: taxYear.optional(),
  /** Free-text over title, case number and authority (FR-SEARCH-02 partial). */
  q: z.string().trim().max(200).optional(),
  /** Only cases with a deadline at or before this ISO date. */
  deadlineBefore: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const baseCaseFields = {
  title: z.string().trim().min(3).max(200),
  caseNumber: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  taxType: z.enum(TAX_TYPES),
  taxYears: z.array(taxYear).min(1, 'Add at least one tax year').max(20),
  authority: z
    .string()
    .trim()
    .max(160)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  deadline: z
    .iso
    .date()
    .optional()
    .transform((v) => (v ? new Date(v) : undefined)),
  assigneeIds: z.array(z.uuid()).max(50).default([]),
};

export const createCaseSchema = z.object(baseCaseFields);

export const updateCaseSchema = z
  .object({
    ...baseCaseFields,
    /** Partial updates: every field optional, at least one present. */
    title: baseCaseFields.title.optional(),
    taxType: baseCaseFields.taxType.optional(),
    taxYears: baseCaseFields.taxYears.optional(),
    assigneeIds: baseCaseFields.assigneeIds.optional(),
    status: z.enum(CASE_STATUSES).optional(),
    /** Set true to clear an existing deadline. */
    clearDeadline: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export const linkDocumentsSchema = z.object({
  documentIds: z.array(z.uuid()).min(1).max(100),
});

export type ListCasesQuery = z.output<typeof listCasesQuerySchema>;
export type CreateCaseInput = z.output<typeof createCaseSchema>;
export type UpdateCaseInput = z.output<typeof updateCaseSchema>;
export type LinkDocumentsInput = z.output<typeof linkDocumentsSchema>;

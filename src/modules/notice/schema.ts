import { z } from 'zod';

/** Notice assistant API contracts (FR-NOTICE-01..06). */

export const noticeItemTypes = ['period', 'topic', 'document_request', 'deadline'] as const;
export const checklistStatuses = ['present', 'missing', 'needs_review', 'not_applicable'] as const;

export const createPasteNoticeSchema = z.object({
  caseId: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  noticeText: z.string().trim().min(1, 'Paste the notice text first.').max(60_000),
});
export type CreatePasteNoticeInput = z.output<typeof createPasteNoticeSchema>;

export const createDocumentNoticeSchema = z.object({
  caseId: z.string().uuid(),
  documentId: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
});
export type CreateDocumentNoticeInput = z.output<typeof createDocumentNoticeSchema>;

export const listNoticesQuerySchema = z.object({
  caseId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListNoticesQuery = z.output<typeof listNoticesQuerySchema>;

/** Human-confirmed item set (FR-NOTICE-02): edits/additions/removals applied wholesale. */
export const confirmItemsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        type: z.enum(noticeItemTypes),
        text: z.string().trim().min(1).max(500),
      }),
    )
    .max(100),
});
export type ConfirmItemsInput = z.output<typeof confirmItemsSchema>;

export const assignChecklistItemSchema = z.object({
  assignedTo: z.string().uuid().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  status: z.enum(checklistStatuses).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});
export type AssignChecklistItemInput = z.output<typeof assignChecklistItemSchema>;

/** Standing disclaimer shown with AI-drafted output (FR-QA-08 / FR-NOTICE-06). */
export const NOTICE_DISCLAIMER =
  'Draft for human review — TaxVault does not provide legal or tax advice.';

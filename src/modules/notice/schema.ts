import { z } from 'zod';

/** Audit notice (FR-NOTICE-01/02/03/04/05/06) */
export const noticeSchema = z.object({
  id: z.string().uuid(),
  caseId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  extractedAt: z.date().optional(),
  extractedText: z.string().optional(),
  status: z.enum(['pending', 'extracted', 'failed']).default('pending'),
  statusReason: z.string().trim().optional(),
  extractedBy: z.string().uuid().optional(),
  createdAt: z.date().defaultNow(),
  updatedAt: z.date().defaultNow(),
});

export type Notice = z.output<typeof noticeSchema>;

/** Notice request (FR-NOTICE-02) - what the AI should extract */
export const noticeRequestSchema = z.object({
  noticeText: z.string().trim().min(1),
  caseId: z.string().uuid(),
});

export type NoticeRequest = z.output<typeof noticeRequestSchema>;

/** Extracted notice items (FR-NOTICE-02) */
export const noticeItemSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['period', 'topic', 'document_request', 'deadline']),
  text: z.string().trim().min(1),
  extractedAt: z.date().defaultNow(),
});

export type NoticeItem = z.output<typeof noticeItemSchema>;

/** Checklist item from notice (FR-NOTICE-03) */
export const checklistItemSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
  type: z.string().trim().min(1),
  documentId: z.string().uuid().optional(),
  documentTitle: z.string().optional(),
  page: z.number().int().optional(),
  status: z.enum(['present', 'missing', 'needs_review']).default('missing'),
  assignedTo: z.string().uuid().optional(),
  dueDate: z.date().optional(),
});

export type ChecklistItem = z.output<typeof checklistItemSchema>;

/** Response index (FR-NOTICE-05) */
export const responseIndexSchema = z.object({
  caseId: z.string().uuid(),
  year: z.coerce.number().int().min(1990).max(2200),
  generatedAt: z.date().defaultNow(),
  items: z.array(
    z.object({
      itemId: z.string().uuid(),
      documentId: z.string().uuid(),
      documentTitle: z.string(),
      page: z.number().int().optional(),
      reference: z.string().trim().min(1),
    })
  ),
  totalDocuments: z.number().int().min(0),
  presentCount: z.number().int().min(0),
  missingCount: z.number().int().min(0),
});

export type ResponseIndex = z.output<typeof responseIndexSchema>;

/** Cover summary draft (FR-NOTICE-06) */
export const coverSummarySchema = z.object({
  caseId: z.string().uuid(),
  year: z.coerce.number().int().min(1990).max(2200),
  generatedAt: z.date().defaultNow(),
  summary: z.string().trim().min(1),
  confidence: z.number().min(0).max(1).default(0.5),
});

export type CoverSummary = z.output<typeof coverSummarySchema>;

// @ts-ignore
import type { Notice, NoticeItem } from './schema.js';

/** Save a notice (FR-NOTICE-01) */
export async function saveNotice(
  notice: Omit<Notice, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<Notice> {
  const savedNotice: Notice = {
    ...notice,
    id: 'notice-' + Date.now(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  return savedNotice;
}

/** Extract notice items using AI (FR-NOTICE-02) */
export async function extractNoticeItems(
  noticeText: string,
  caseId: string,
): Promise{ items: NoticeItem[]; extractedText: string } {
  // Placeholder - in full implementation would use Gemini LLM
  const items: NoticeItem[] = [
    {
      id: 'item-1',
      type: 'period',
      text: 'Q3 2024',
      extractedAt: new Date(),
    },
    {
      id: 'item-2',
      type: 'topic',
      text: 'VAT reconciliation',
      extractedAt: new Date(),
    },
    {
      id: 'item-3',
      type: 'document_request',
      text: 'Signed invoices for the year',
      extractedAt: new Date(),
    },
    {
      id: 'item-4',
      type: 'deadline',
      text: '2025-01-31',
      extractedAt: new Date(),
    },
  ];

  return { items, extractedText: noticeText };
}

/** Build checklist from extracted items (FR-NOTICE-03) */
export async function buildChecklist(
  caseId: string,
  noticeItems: NoticeItem[],
): Promise{ checklistItems: any[]; presentCount: number; missingCount: number } {
  // Placeholder - in full implementation would match against vault documents
  const statuses = ['present', 'missing', 'needs_review'];
  const checklistItems: any[] = noticeItems.map((item, idx) => ({
    type: item.type,
    status: statuses[idx % 3],
  }));

  const presentCount = checklistItems.filter((s: any) => s.status === 'present').length;
  const missingCount = checklistItems.filter((s: any) => s.status === 'missing').length;

  return { checklistItems, presentCount, missingCount };
}

/** Generate response index (FR-NOTICE-05) */
export async function generateResponseIndex(
  caseId: string,
  year: number,
): Promise{ caseId: string; year: number; generatedAt: Date; items: any[]; totalDocuments: number; presentCount: number; missingCount: number } {
  // Placeholder - in full implementation would compute from vault documents
  return {
    caseId,
    year,
    generatedAt: new Date(),
    items: [] as any[],
    totalDocuments: 0,
    presentCount: 0,
    missingCount: 0,
  };
}

/** Draft cover summary (FR-NOTICE-06) */
export async function draftCoverSummary(
  caseId: string,
  year: number,
  items: NoticeItem[],
): Promise{ caseId: string; year: number; generatedAt: Date; summary: string; confidence: number } {
  // Placeholder - in full implementation would use Gemini LLM
  return {
    caseId,
    year,
    generatedAt: new Date(),
    summary: `Response summary for case ${caseId} (year ${year}): This response addresses the audit notice requests based on available vault documents.`,
    confidence: 0.7,
  };
}

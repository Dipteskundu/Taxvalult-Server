import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import type { AuthUser } from '../../middleware/auth.js';
import { getLlmAdapter } from '../../integrations/llm/index.js';
import { logger } from '../../config/logger.js';
import * as searchRepo from '../search/repository.js';
import { extractItemsFromText, parseNoticeDate, type ExtractedNoticeItem } from './extract.js';
import * as repo from './repository.js';
import { NOTICE_DISCLAIMER } from './schema.js';
import type {
  AssignChecklistItemInput,
  ConfirmItemsInput,
  CreateDocumentNoticeInput,
  CreatePasteNoticeInput,
  ListNoticesQuery,
} from './schema.js';

/**
 * Notice assistant service (FR-NOTICE-01..06).
 *
 * Flow: intake (paste an uploaded document) → AI extraction as *suggestions*
 * → human confirms/edits → checklist matches each request against the case's
 * vault documents → response index + cover summary for export. Every step is
 * written to the audit trail (FR-LOG-01). Nothing extracted by the model is
 * treated as fact until a person confirms it.
 */

type NoticeRow = Awaited<ReturnType<typeof repo.getNotice>>; // fixed Promise generic syntax

function noticeView(row: NonNullable<NoticeRow>, itemCount?: number) {
  const { rawText: _rawText, ...rest } = row;
  return { ...rest, itemCount: itemCount ?? 0 };
}

async function requireNotice(actor: AuthUser, noticeId: string) {
  const notice = await repo.getNotice(actor.tenantId, noticeId);
  if (!notice) throw ApiError.notFound('Notice not found in your organization.');
  return notice;
}

async function requireCase(actor: AuthUser, caseId: string): Promise<void> {
  if (!(await repo.caseExists(actor.tenantId, caseId))) {
    throw ApiError.notFound('Case not found in your organization.');
  }
}

/** Notice source text: pasted body, or the linked document's extracted text. */
async function noticeSourceText(notice: NonNullable<NoticeRow>): Promise<string | null> {
  if (notice.rawText) return notice.rawText;
  if (notice.documentId) {
    const doc = await repo.getDocumentText(notice.tenantId, notice.documentId);
    return doc?.extractedText ?? null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Intake (FR-NOTICE-01)
// ---------------------------------------------------------------------------

export async function createFromPaste(actor: AuthUser, input: CreatePasteNoticeInput, ip: string | null) {
  await requireCase(actor, input.caseId);
  const notice = await repo.insertNotice({
    tenantId: actor.tenantId,
    caseId: input.caseId,
    title: input.title ?? defaultTitle(),
    sourceType: 'paste',
    rawText: input.noticeText,
    status: 'pending',
    createdBy: actor.id,
  });
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.created',
    entityType: 'notice',
    entityId: notice.id,
    ip,
    metadata: { caseId: input.caseId, source: 'paste', title: notice.title },
  });
  return { notice: noticeView(notice) };
}

export async function createFromDocument(actor: AuthUser, input: CreateDocumentNoticeInput, ip: string | null) {
  await requireCase(actor, input.caseId);
  const doc = await repo.getDocumentText(actor.tenantId, input.documentId);
  if (!doc || doc.deletedAt) throw ApiError.notFound('Document not found in your organization.');

  const notice = await repo.insertNotice({
    tenantId: actor.tenantId,
    caseId: input.caseId,
    title: input.title ?? doc.title,
    sourceType: 'document',
    documentId: input.documentId,
    status: 'pending',
    createdBy: actor.id,
  });
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.created',
    entityType: 'notice',
    entityId: notice.id,
    ip,
    metadata: { caseId: input.caseId, source: 'document', documentId: input.documentId, title: notice.title },
  });
  return { notice: noticeView(notice) };
}

function defaultTitle(): string {
  return `Audit notice — ${new Date().toLocaleDateString('en-GB')}`;
}

export async function list(actor: AuthUser, query: ListNoticesQuery) {
  const { items, total, counts } = await repo.listNotices(actor.tenantId, query.caseId, query.limit, query.offset);
  return {
    items: items.map((n) => noticeView(n, counts.get(n.id) ?? 0)),
    total,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function getDetail(actor: AuthUser, noticeId: string) {
  const notice = await requireNotice(actor, noticeId);
  const [items, checklist] = await Promise.all([
    repo.listItems(actor.tenantId, noticeId),
    repo.listChecklist(actor.tenantId, noticeId),
  ]);
  return {
    notice: { ...noticeView(notice, items.length), rawText: notice.rawText },
    items,
    checklist: checklist.map(checklistView),
  };
}

function checklistView(row: repo.ChecklistRow) {
  return {
    id: row.id,
    noticeId: row.noticeId,
    itemId: row.itemId,
    type: row.itemType,
    text: row.itemText,
    documentId: row.documentId,
    documentTitle: row.documentTitle,
    chunkId: row.chunkId,
    page: row.page,
    status: row.status,
    assignedTo: row.assignedTo,
    assigneeName: row.assigneeName,
    dueDate: row.dueDate,
    note: row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Extraction (FR-NOTICE-02)
// ---------------------------------------------------------------------------

const EXTRACTION_PROMPT = (rawText: string) => [
  'You are TaxVault, a tax evidence assistant. Extract from the audit notice below:',
  '- periods: time periods the notice covers (e.g. "Q3 2024", "FY 2023-24")',
  '- topics: tax types/issues mentioned (e.g. "VAT", "withholding tax")',
  '- document_requests: each specific document or evidence the authority asks for, as its own item',
  '- deadlines: stated response due dates, verbatim',
  '',
  'Respond with ONLY a JSON object: {"periods":[...],"topics":[...],"document_requests":[...],"deadlines":[...]}',
  'Include only what is actually in the text; never invent items.',
  '',
  'NOTICE:',
  rawText.slice(0, 12_000),
].join('\n');

/** LLM extraction with a deterministic rule-based fallback (FR-NOTICE-02). */
export async function extractFromText(rawText: string): Promise<{
  items: ExtractedNoticeItem[];
  deadlineIso: string | null;
  source: 'llm' | 'rules';
}> {
  const adapter = getLlmAdapter();
  if (adapter.name !== 'mock') {
    try {
      const out = await adapter.generateText(EXTRACTION_PROMPT(rawText));
      const parsed = parseLlmExtraction(out);
      if (parsed && parsed.items.length > 0) {
        return { ...parsed, source: 'llm' };
      }
    } catch (err) {
      logger.warn({ err }, 'notice LLM extraction failed; using rules');
    }
  }
  const { items, deadlineIso } = extractItemsFromText(rawText);
  return { items, deadlineIso, source: 'rules' };
}

function parseLlmExtraction(out: string): { items: ExtractedNoticeItem[]; deadlineIso: string | null } | null {
  if (!out) return null;
  const match = out.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let data: unknown;
  try {
    data = JSON.parse(match[0]);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const items: ExtractedNoticeItem[] = [];
  const pushAll = (field: string, type: ExtractedNoticeItem['type']) => {
    const value = record[field];
    if (!Array.isArray(value)) return;
    for (const entry of value) {
      if (typeof entry === 'string' && entry.trim()) {
        items.push({ type, text: entry.trim().slice(0, 500) });
      }
    }
  };
  pushAll('periods', 'period');
  pushAll('topics', 'topic');
  pushAll('document_requests', 'document_request');
  pushAll('deadlines', 'deadline');

  let deadlineIso: string | null = null;
  for (const item of items) {
    if (item.type !== 'deadline') continue;
    deadlineIso = parseNoticeDate(item.text);
    if (deadlineIso) break;
  }
  return items.length > 0 ? { items: items.slice(0, 40), deadlineIso } : null;
}

export async function runExtraction(actor: AuthUser, noticeId: string, ip: string | null) {
  const notice = await requireNotice(actor, noticeId);
  const rawText = await noticeSourceText(notice);
  if (!rawText) {
    throw ApiError.badRequest(
      'The notice text is not ready yet. If this notice came from a document, wait for extraction to finish (or retry it on the Documents page) and try again.',
    );
  }

  const { items, deadlineIso, source } = await extractFromText(rawText);
  await repo.replaceItems(
    actor.tenantId,
    noticeId,
    items.map((item, idx) => ({ ...item, confirmed: false, sortOrder: idx })),
  );
  await repo.deleteChecklistForNotice(actor.tenantId, noticeId);
  await repo.updateNotice(actor.tenantId, noticeId, {
    status: 'extracted',
    statusReason: null,
    extractedAt: new Date(),
    extractedBy: actor.id,
    ...(deadlineIso ? { deadline: new Date(deadlineIso) } : {}),
  });

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.extracted',
    entityType: 'notice',
    entityId: noticeId,
    ip,
    metadata: { itemCount: items.length, source, caseId: notice.caseId },
  });

  return { items: await repo.listItems(actor.tenantId, noticeId), source };
}

/** Human review outcome (FR-NOTICE-02): the confirmed set replaces suggestions. */
export async function confirmItems(actor: AuthUser, noticeId: string, input: ConfirmItemsInput, ip: string | null) {
  const notice = await requireNotice(actor, noticeId);
  const rows = await repo.replaceItems(
    actor.tenantId,
    noticeId,
    input.items.map((item, idx) => ({
      type: item.type,
      text: item.text,
      confirmed: true,
      sortOrder: idx,
    })),
  );
  await repo.updateNotice(actor.tenantId, noticeId, { status: 'confirmed', statusReason: null });

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.items_confirmed',
    entityType: 'notice',
    entityId: noticeId,
    ip,
    metadata: { itemCount: rows.length, caseId: notice.caseId },
  });
  return { items: rows };
}

// ---------------------------------------------------------------------------
// Response checklist (FR-NOTICE-03/04)
// ---------------------------------------------------------------------------

const CHECKLIST_TYPES = new Set<ExtractedNoticeItem['type']>(['document_request', 'topic']);

/**
 * Match each confirmed request against the case's vault documents.
 * A body-text (chunk) hit with a page means the evidence is present; a
 * title-only hit is flagged needs_review so a human verifies it.
 */
export async function buildChecklist(actor: AuthUser, noticeId: string, ip: string | null) {
  const notice = await requireNotice(actor, noticeId);
  const items = (await repo.listItems(actor.tenantId, noticeId)).filter((i) =>
    CHECKLIST_TYPES.has(i.type) && (i.confirmed || notice.status === 'extracted'),
  );
  if (items.length === 0) {
    throw ApiError.badRequest('Confirm the extracted items first — there is nothing to match yet.');
  }

  // Preserve human assignments/due dates across rebuilds.
  const previous = new Map((await repo.listChecklist(actor.tenantId, noticeId)).map((r) => [r.itemId, r]));
  await repo.deleteChecklistForNotice(actor.tenantId, noticeId);

  let present = 0;
  let missing = 0;
  let needsReview = 0;
  for (const item of items) {
    const { items: hits } = await searchRepo.search(actor.tenantId, {
      q: item.text,
      caseId: notice.caseId,
      limit: 5,
      offset: 0,
    });
    const top = hits[0];
    const status = !top ? 'missing' : top.page !== null ? 'present' : 'needs_review';
    if (status === 'present') present += 1;
    else if (status === 'missing') missing += 1;
    else needsReview += 1;

    const prior = previous.get(item.id);
    await repo.insertChecklistRow({
      tenantId: actor.tenantId,
      noticeId,
      itemId: item.id,
      documentId: top?.documentId ?? null,
      chunkId: top?.chunkId ?? null,
      page: top?.page ?? null,
      status,
      assignedTo: prior?.assignedTo ?? null,
      dueDate: prior?.dueDate ?? null,
    });
  }

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.checklist_built',
    entityType: 'notice',
    entityId: noticeId,
    ip,
    metadata: { caseId: notice.caseId, present, missing, needsReview },
  });

  return {
    checklist: (await repo.listChecklist(actor.tenantId, noticeId)).map(checklistView),
    presentCount: present,
    missingCount: missing,
    needsReviewCount: needsReview,
  };
}

export async function assignItem(
  actor: AuthUser,
  noticeId: string,
  itemId: string,
  input: AssignChecklistItemInput,
  ip: string | null,
) {
  await requireNotice(actor, noticeId);
  const row = await repo.getChecklistRow(actor.tenantId, noticeId, itemId);
  if (!row) throw ApiError.notFound('Checklist item not found. Build the checklist first.');

  const patch: Parameters<typeof repo.updateChecklistRow>[2] = {};
  if (input.assignedTo !== undefined) patch.assignedTo = input.assignedTo;
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (input.status !== undefined) patch.status = input.status;
  if (input.note !== undefined) patch.note = input.note;

  const updated = await repo.updateChecklistRow(actor.tenantId, row.id, patch);
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.item_assigned',
    entityType: 'notice',
    entityId: noticeId,
    ip,
    metadata: { itemId, assignedTo: input.assignedTo ?? undefined, dueDate: input.dueDate ?? undefined },
  });
  const fresh = (await repo.listChecklist(actor.tenantId, noticeId)).find((r) => r.id === updated?.id);
  return { item: fresh ? checklistView(fresh) : updated };
}

// ---------------------------------------------------------------------------
// Response index + cover summary (FR-NOTICE-05/06)
// ---------------------------------------------------------------------------

export async function responseIndex(actor: AuthUser, noticeId: string) {
  const notice = await requireNotice(actor, noticeId);
  const rows = await repo.listChecklist(actor.tenantId, noticeId);
  const items = rows
    .filter((r) => r.documentId)
    .map((r) => ({
      itemId: r.itemId,
      documentId: r.documentId!,
      documentTitle: r.documentTitle ?? 'Document',
      page: r.page,
      reference: r.page ? `${r.documentTitle ?? 'Document'} p.${r.page}` : (r.documentTitle ?? 'Document'),
      status: r.status,
      request: r.itemText,
    }));
  return {
    noticeId,
    caseId: notice.caseId,
    title: notice.title,
    generatedAt: new Date().toISOString(),
    items,
    totalDocuments: new Set(items.map((i) => i.documentId)).size,
    presentCount: rows.filter((r) => r.status === 'present').length,
    missingCount: rows.filter((r) => r.status === 'missing').length,
    needsReviewCount: rows.filter((r) => r.status === 'needs_review').length,
    disclaimer: NOTICE_DISCLAIMER,
  };
}

function csvCell(value: string | number | null): string {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function responseIndexCsv(actor: AuthUser, noticeId: string): Promise<string> {
  const index = await responseIndex(actor, noticeId);
  const lines = [
    'Reference,Document,Page,Status,Notice request',
    ...index.items.map((i) =>
      [i.reference, i.documentTitle, i.page ?? '', i.status, i.request].map(csvCell).join(','),
    ),
  ];
  return lines.join('\n') + '\n';
}

export async function draftCoverSummary(actor: AuthUser, noticeId: string, ip: string | null) {
  const notice = await requireNotice(actor, noticeId);
  const rows = await repo.listChecklist(actor.tenantId, noticeId);
  if (rows.length === 0) {
    throw ApiError.badRequest('Build the checklist first — the cover summary describes its outcome.');
  }

  const present = rows.filter((r) => r.status === 'present');
  const missing = rows.filter((r) => r.status === 'missing');
  const review = rows.filter((r) => r.status === 'needs_review');

  const adapter = getLlmAdapter();
  let summary = '';
  if (adapter.name !== 'mock') {
    const prompt = [
      'You are TaxVault. Draft a concise cover summary (150-200 words) that a taxpayer sends to an audit authority with their response pack.',
      'Reference only the documents listed below; never invent documents, amounts or dates.',
      'State plainly which requests are answered with evidence, which still need review, and which are missing.',
      '',
      `Notice title: ${notice.title}`,
      present.length
        ? 'ANSWERED WITH EVIDENCE:\n' + present.map((r) => `- ${r.itemText} — ${r.documentTitle}${r.page ? ` (p.${r.page})` : ''}`).join('\n')
        : 'ANSWERED WITH EVIDENCE: none yet',
      review.length
        ? 'NEEDS REVIEW:\n' + review.map((r) => `- ${r.itemText} — possible match: ${r.documentTitle ?? 'unknown'}`).join('\n')
        : '',
      missing.length
        ? 'STILL MISSING:\n' + missing.map((r) => `- ${r.itemText}`).join('\n')
        : 'STILL MISSING: none',
    ]
      .filter(Boolean)
      .join('\n');
    summary = (await adapter.generateText(prompt)).trim();
  }

  if (!summary) {
    const lines = [
      `Response to: ${notice.title}`,
      '',
      `This pack responds to ${rows.length} request(s) extracted from the audit notice.`,
      present.length
        ? `\nAnswered with evidence (${present.length}): ` +
          present.map((r) => `${r.itemText} [${r.documentTitle}${r.page ? `, p.${r.page}` : ''}]`).join('; ') +
          '.'
        : '\nNo request is answered with matched evidence yet.',
      review.length
        ? `\nUnder review (${review.length}): ` +
          review.map((r) => `${r.itemText} — possible match ${r.documentTitle ?? 'to be confirmed'}`).join('; ') +
          '.'
        : '',
      missing.length
        ? `\nStill to provide (${missing.length}): ` + missing.map((r) => r.itemText).join('; ') + '.'
        : '\nAll requests have a matched document.',
      '',
      NOTICE_DISCLAIMER,
    ];
    summary = lines.filter(Boolean).join('\n');
  }

  const generatedAt = new Date();
  await repo.updateNotice(actor.tenantId, noticeId, { coverSummary: summary, coverGeneratedAt: generatedAt });
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'notice.cover_drafted',
    entityType: 'notice',
    entityId: noticeId,
    ip,
    metadata: { caseId: notice.caseId, present: present.length, missing: missing.length },
  });

  return {
    summary,
    confidence: adapter.name === 'mock' ? 0.5 : 0.7,
    generatedAt: generatedAt.toISOString(),
    disclaimer: NOTICE_DISCLAIMER,
  };
}

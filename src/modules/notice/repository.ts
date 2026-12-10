import { and, count, desc, eq } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import {
  cases,
  documents,
  noticeChecklistItems,
  noticeItems,
  notices,
  users,
} from '../../db/schema.js';
import type { NewNotice, NoticeChecklistItem } from '../../db/schema.js';

/**
 * Notice repository (FR-NOTICE): the only layer that touches the database.
 * Every query is tenant-scoped; callers pass the actor's tenantId.
 */

export async function caseExists(tenantId: string, caseId: string): Promise<boolean> {
  const db = requireDb();
  const [row] = await db
    .select({ id: cases.id })
    .from(cases)
    .where(and(eq(cases.id, caseId), eq(cases.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}

export async function insertNotice(input: NewNotice) {
  const db = requireDb();
  const [row] = await db.insert(notices).values(input).returning();
  if (!row) throw new Error('failed to insert notice');
  return row;
}

export async function getNotice(tenantId: string, noticeId: string) {
  const db = requireDb();
  const [row] = await db
    .select()
    .from(notices)
    .where(and(eq(notices.id, noticeId), eq(notices.tenantId, tenantId)))
    .limit(1);
  return row;
}

export async function listNotices(tenantId: string, caseId: string | undefined, limit: number, offset: number) {
  const db = requireDb();
  const conditions = [eq(notices.tenantId, tenantId)];
  if (caseId) conditions.push(eq(notices.caseId, caseId));
  const where = and(...conditions);

  const [totalRow] = await db.select({ value: count() }).from(notices).where(where);
  const rows = await db
    .select()
    .from(notices)
    .where(where)
    .orderBy(desc(notices.createdAt))
    .limit(limit)
    .offset(offset);

  // Item counts per notice, in one grouped query for the visible page.
  const counts = new Map<string, number>();
  if (rows.length > 0) {
    const itemRows = await db
      .select({ noticeId: noticeItems.noticeId, value: count() })
      .from(noticeItems)
      .where(eq(noticeItems.tenantId, tenantId))
      .groupBy(noticeItems.noticeId);
    for (const r of itemRows) counts.set(r.noticeId, Number(r.value));
  }

  return { items: rows, total: totalRow?.value ?? 0, counts };
}

export async function updateNotice(
  tenantId: string,
  noticeId: string,
  patch: Partial<NewNotice>,
) {
  const db = requireDb();
  const [row] = await db
    .update(notices)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(notices.id, noticeId), eq(notices.tenantId, tenantId)))
    .returning();
  return row;
}

/** Extracted text (and title) for a document-sourced notice. */
export async function getDocumentText(tenantId: string, documentId: string) {
  const db = requireDb();
  const [row] = await db
    .select({
      id: documents.id,
      title: documents.title,
      extractedText: documents.extractedText,
      status: documents.status,
      deletedAt: documents.deletedAt,
    })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
    .limit(1);
  return row;
}

export interface InsertItem {
  type: 'period' | 'topic' | 'document_request' | 'deadline';
  text: string;
  confirmed: boolean;
  sortOrder: number;
}

export async function replaceItems(tenantId: string, noticeId: string, items: InsertItem[]) {
  const db = requireDb();
  await db
    .delete(noticeItems)
    .where(and(eq(noticeItems.noticeId, noticeId), eq(noticeItems.tenantId, tenantId)));
  if (items.length === 0) return [];
  const rows = await db
    .insert(noticeItems)
    .values(items.map((i) => ({ tenantId, noticeId, ...i })))
    .returning();
  return rows;
}

export async function listItems(tenantId: string, noticeId: string) {
  const db = requireDb();
  return db
    .select()
    .from(noticeItems)
    .where(and(eq(noticeItems.noticeId, noticeId), eq(noticeItems.tenantId, tenantId)))
    .orderBy(noticeItems.sortOrder, noticeItems.createdAt);
}

export async function deleteChecklistForNotice(tenantId: string, noticeId: string): Promise<void> {
  const db = requireDb();
  await db
    .delete(noticeChecklistItems)
    .where(
      and(
        eq(noticeChecklistItems.noticeId, noticeId),
        eq(noticeChecklistItems.tenantId, tenantId),
      ),
    );
}

export async function listChecklist(tenantId: string, noticeId: string) {
  const db = requireDb();
  const rows = await db
    .select({
      id: noticeChecklistItems.id,
      noticeId: noticeChecklistItems.noticeId,
      itemId: noticeChecklistItems.itemId,
      documentId: noticeChecklistItems.documentId,
      chunkId: noticeChecklistItems.chunkId,
      page: noticeChecklistItems.page,
      status: noticeChecklistItems.status,
      assignedTo: noticeChecklistItems.assignedTo,
      dueDate: noticeChecklistItems.dueDate,
      note: noticeChecklistItems.note,
      createdAt: noticeChecklistItems.createdAt,
      updatedAt: noticeChecklistItems.updatedAt,
      itemType: noticeItems.type,
      itemText: noticeItems.text,
      documentTitle: documents.title,
      assigneeName: users.name,
      assigneeEmail: users.email,
    })
    .from(noticeChecklistItems)
    .innerJoin(noticeItems, eq(noticeChecklistItems.itemId, noticeItems.id))
    .leftJoin(documents, eq(noticeChecklistItems.documentId, documents.id))
    .leftJoin(users, eq(noticeChecklistItems.assignedTo, users.id))
    .where(
      and(
        eq(noticeChecklistItems.noticeId, noticeId),
        eq(noticeChecklistItems.tenantId, tenantId),
      ),
    )
    .orderBy(noticeItems.sortOrder, noticeChecklistItems.createdAt);
  return rows;
}

export type ChecklistRow = Awaited<ReturnType<typeof listChecklist>>[number];

export async function insertChecklistRow(input: {
  tenantId: string;
  noticeId: string;
  itemId: string;
  documentId: string | null;
  chunkId: string | null;
  page: number | null;
  status: NoticeChecklistItem['status'];
  assignedTo: string | null;
  dueDate: Date | null;
}) {
  const db = requireDb();
  const [row] = await db
    .insert(noticeChecklistItems)
    .values(input)
    .returning();
  return row;
}

export async function getChecklistRow(tenantId: string, noticeId: string, itemId: string) {
  const db = requireDb();
  const [row] = await db
    .select()
    .from(noticeChecklistItems)
    .where(
      and(
        eq(noticeChecklistItems.noticeId, noticeId),
        eq(noticeChecklistItems.itemId, itemId),
        eq(noticeChecklistItems.tenantId, tenantId),
      ),
    )
    .limit(1);
  return row;
}

export async function updateChecklistRow(
  tenantId: string,
  rowId: string,
  patch: Partial<NoticeChecklistItem>,
) {
  const db = requireDb();
  const [row] = await db
    .update(noticeChecklistItems)
    .set({ ...patch, updatedAt: new Date() })
    .where(
      and(eq(noticeChecklistItems.id, rowId), eq(noticeChecklistItems.tenantId, tenantId)),
    )
    .returning();
  return row;
}

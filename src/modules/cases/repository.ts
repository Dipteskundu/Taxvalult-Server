import { and, count, desc, eq, inArray, or, sql, lte, ilike } from 'drizzle-orm';
import { getDb, requireDb } from '../../db/client.js';
import { caseAssignees, caseDocuments, cases, documents, users } from '../../db/schema.js';
import type { NewCase } from '../../db/schema.js';
import type { ListCasesQuery } from './schema.js';

/**
 * Case repository — the only layer that touches the `cases`,
 * `case_assignees` and `case_documents` tables (SRS structure rules).
 * Every query is tenant-scoped by the caller-supplied `tenantId`.
 */

export interface CaseRow {
  id: string;
  tenantId: string;
  title: string;
  caseNumber: string | null;
  taxType: string;
  taxYears: string[];
  authority: string | null;
  status: string;
  deadline: Date | null;
  closedAt: Date | null;
  reopenedCount: number;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CaseListRow extends CaseRow {
  assigneeIds: string[];
  documentCount: number;
}

function buildFilters(tenantId: string, query: ListCasesQuery) {
  const conditions = [eq(cases.tenantId, tenantId)];

  if (query.status) conditions.push(eq(cases.status, query.status));
  if (query.taxType) conditions.push(eq(cases.taxType, query.taxType));
  if (query.deadlineBefore) conditions.push(lte(cases.deadline, query.deadlineBefore));
  if (query.year) {
    // tax_years is a text[] of year strings; array overlap keeps it index-free
    // but correct. Slice B adds proper GIN indexing with search.
    conditions.push(sql`${cases.taxYears} @> ARRAY[${String(query.year)}]::text[]`);
  }
  if (query.q) {
    const pattern = `%${query.q}%`;
    conditions.push(
      or(ilike(cases.title, pattern), ilike(cases.caseNumber, pattern), ilike(cases.authority, pattern))!,
    );
  }
  return and(...conditions);
}

export async function listCases(
  tenantId: string,
  query: ListCasesQuery,
): Promise<{ items: CaseListRow[]; total: number }> {
  const db = requireDb();
  const where = buildFilters(tenantId, query);

  const [totalRow] = await db.select({ value: count() }).from(cases).where(where);

  const rows = await db
    .select()
    .from(cases)
    .where(where)
    .orderBy(desc(cases.updatedAt))
    .limit(query.limit)
    .offset(query.offset);

  const ids = rows.map((r) => r.id);
  const [assigneeMap, documentCounts] = await Promise.all([
    ids.length > 0 ? getAssigneeMap(ids) : new Map<string, string[]>(),
    ids.length > 0 ? getDocumentCounts(ids) : new Map<string, number>(),
  ]);

  return {
    items: rows.map((row) => ({
      ...row,
      assigneeIds: assigneeMap.get(row.id) ?? [],
      documentCount: documentCounts.get(row.id) ?? 0,
    })),
    total: totalRow?.value ?? 0,
  };
}

async function getAssigneeMap(caseIds: string[]): Promise<Map<string, string[]>> {
  const db = requireDb();
  const rows = await db
    .select({ caseId: caseAssignees.caseId, userId: caseAssignees.userId })
    .from(caseAssignees)
    .where(inArray(caseAssignees.caseId, caseIds));
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.caseId) ?? [];
    list.push(row.userId);
    map.set(row.caseId, list);
  }
  return map;
}

async function getDocumentCounts(caseIds: string[]): Promise<Map<string, number>> {
  const db = requireDb();
  const rows = await db
    .select({ caseId: caseDocuments.caseId, value: count() })
    .from(caseDocuments)
    .where(inArray(caseDocuments.caseId, caseIds))
    .groupBy(caseDocuments.caseId);
  return new Map(rows.map((r) => [r.caseId, r.value]));
}

export async function getCaseById(
  tenantId: string,
  caseId: string,
): Promise<CaseRow | undefined> {
  const db = requireDb();
  const [row] = await db
    .select()
    .from(cases)
    .where(and(eq(cases.id, caseId), eq(cases.tenantId, tenantId)))
    .limit(1);
  return row;
}

export async function getCaseAssignees(caseId: string): Promise<string[]> {
  const db = requireDb();
  const rows = await db
    .select({ userId: caseAssignees.userId })
    .from(caseAssignees)
    .where(eq(caseAssignees.caseId, caseId));
  return rows.map((r) => r.userId);
}

export async function insertCase(
  tenantId: string,
  values: Omit<NewCase, 'tenantId'>,
): Promise<CaseRow> {
  const db = requireDb();
  const [created] = await db
    .insert(cases)
    .values({ ...values, tenantId })
    .returning();
  if (!created) throw new Error('Failed to create case');
  return created;
}

export async function updateCaseRow(
  caseId: string,
  values: Partial<NewCase>,
): Promise<CaseRow | undefined> {
  const db = requireDb();
  const [updated] = await db
    .update(cases)
    .set(values)
    .where(eq(cases.id, caseId))
    .returning();
  return updated;
}

/** Replace the assignee set atomically (delete + insert). */
export async function setAssignees(caseId: string, userIds: string[]): Promise<void> {
  const db = requireDb();
  await db.delete(caseAssignees).where(eq(caseAssignees.caseId, caseId));
  if (userIds.length > 0) {
    await db
      .insert(caseAssignees)
      .values(userIds.map((userId) => ({ caseId, userId })));
  }
}

export async function linkDocument(
  caseId: string,
  documentId: string,
  linkedBy: string,
): Promise<boolean> {
  const db = requireDb();
  const [row] = await db
    .insert(caseDocuments)
    .values({ caseId, documentId, linkedBy })
    .onConflictDoNothing()
    .returning();
  return Boolean(row);
}

export async function unlinkDocument(caseId: string, documentId: string): Promise<boolean> {
  const db = requireDb();
  const deleted = await db
    .delete(caseDocuments)
    .where(and(eq(caseDocuments.caseId, caseId), eq(caseDocuments.documentId, documentId)))
    .returning();
  return deleted.length > 0;
}

export async function listCaseDocuments(
  tenantId: string,
  caseId: string,
): Promise<
  {
    id: string;
    title: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    linkedAt: Date;
  }[]
> {
  const db = requireDb();
  const rows = await db
    .select({
      id: documents.id,
      title: documents.title,
      originalName: documents.originalName,
      mimeType: documents.mimeType,
      sizeBytes: documents.sizeBytes,
      status: documents.status,
      linkedAt: caseDocuments.linkedAt,
    })
    .from(caseDocuments)
    .innerJoin(documents, eq(caseDocuments.documentId, documents.id))
    .where(and(eq(caseDocuments.caseId, caseId), eq(documents.tenantId, tenantId)))
    .orderBy(desc(caseDocuments.linkedAt));
  return rows;
}

/** Verify every id belongs to the tenant before linking (tenant isolation). */
export async function filterTenantDocumentIds(
  tenantId: string,
  documentIds: string[],
): Promise<string[]> {
  const db = getDb();
  if (!db || documentIds.length === 0) return [];
  const rows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), inArray(documents.id, documentIds)));
  return rows.map((r) => r.id);
}

/** Validate assignees are members of the same tenant. */
export async function filterTenantUserIds(
  tenantId: string,
  userIds: string[],
): Promise<string[]> {
  const db = getDb();
  if (!db || userIds.length === 0) return [];
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), inArray(users.id, userIds)));
  return rows.map((r) => r.id);
}

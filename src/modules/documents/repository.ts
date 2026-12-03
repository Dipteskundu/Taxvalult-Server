import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { caseDocuments, documents, documentVersions, users } from '../../db/schema.js';
import type { NewDocument } from '../../db/schema.js';
import type { ListDocumentsQuery } from './schema.js';

/**
 * Document repository — the only layer that touches `documents`,
 * `document_versions` and `case_documents` (SRS structure rules).
 * Soft-deleted rows are excluded unless the caller opts in (FR-DOC-10).
 */

export interface DocumentRow {
  id: string;
  tenantId: string;
  title: string;
  originalName: string;
  docType: string | null;
  taxType: string | null;
  taxYear: number | null;
  counterparty: string | null;
  tags: string[];
  confidentiality: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  status: string;
  statusReason: string | null;
  extractedText: string | null;
  extractedAt: Date | null;
  uploadedBy: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function buildFilters(tenantId: string, query: ListDocumentsQuery) {
  const conditions = [eq(documents.tenantId, tenantId)];

  if (!query.includeDeleted) conditions.push(isNull(documents.deletedAt));
  if (query.status) conditions.push(eq(documents.status, query.status));
  if (query.taxType) conditions.push(eq(documents.taxType, query.taxType));
  if (query.docType) conditions.push(eq(documents.docType, query.docType));
  if (query.year) conditions.push(eq(documents.taxYear, query.year));
  if (query.uploadedBy) conditions.push(eq(documents.uploadedBy, query.uploadedBy));
  if (query.createdAfter) conditions.push(gte(documents.createdAt, query.createdAfter));
  if (query.createdBefore) conditions.push(lte(documents.createdAt, query.createdBefore));
  if (query.tag) {
    conditions.push(sql`${documents.tags} @> ARRAY[${query.tag}]::text[]`);
  }
  if (query.caseId) {
    // Restrict to documents linked to this case (FR-CASE-03 join).
    conditions.push(
      sql`${documents.id} IN (SELECT document_id FROM case_documents WHERE case_id = ${query.caseId})`,
    );
  }
  if (query.q) {
    const pattern = `%${query.q}%`;
    conditions.push(or(ilike(documents.title, pattern), ilike(documents.originalName, pattern))!);
  }
  return and(...conditions);
}

export async function listDocuments(
  tenantId: string,
  query: ListDocumentsQuery,
): Promise<{ items: DocumentRow[]; total: number }> {
  const db = requireDb();
  const where = buildFilters(tenantId, query);

  const [totalRow] = await db.select({ value: count() }).from(documents).where(where);
  const rows = await db
    .select({
      id: documents.id,
      tenantId: documents.tenantId,
      title: documents.title,
      originalName: documents.originalName,
      docType: documents.docType,
      taxType: documents.taxType,
      taxYear: documents.taxYear,
      counterparty: documents.counterparty,
      tags: documents.tags,
      confidentiality: documents.confidentiality,
      mimeType: documents.mimeType,
      sizeBytes: documents.sizeBytes,
      sha256: documents.sha256,
      storageKey: documents.storageKey,
      status: documents.status,
      statusReason: documents.statusReason,
      // Never ship the full extracted text in list responses.
      extractedText: sql<string | null>`null`.as('extracted_text'),
      extractedAt: documents.extractedAt,
      uploadedBy: documents.uploadedBy,
      deletedAt: documents.deletedAt,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
      uploaderName: users.name,
    })
    .from(documents)
    .leftJoin(users, eq(documents.uploadedBy, users.id))
    .where(where)
    .orderBy(desc(documents.createdAt))
    .limit(query.limit)
    .offset(query.offset);

  return {
    items: rows.map(({ uploaderName, ...row }) => ({ ...row, uploaderName })),
    total: totalRow?.value ?? 0,
  } as { items: DocumentRow[]; total: number };
}

export async function getDocumentById(
  tenantId: string,
  documentId: string,
): Promise<DocumentRow | undefined> {
  const db = requireDb();
  const [row] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
    .limit(1);
  return row;
}

/** Find a live document with the same hash in this tenant (FR-DOC-04). */
export async function findByHash(
  tenantId: string,
  sha256: string,
): Promise<DocumentRow | undefined> {
  const db = requireDb();
  const [row] = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, tenantId),
        eq(documents.sha256, sha256),
        isNull(documents.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

export async function insertDocument(
  values: NewDocument & { tenantId: string },
): Promise<DocumentRow> {
  const db = requireDb();
  const [created] = await db.insert(documents).values(values).returning();
  if (!created) throw new Error('Failed to create document');
  return created;
}

export async function updateDocumentRow(
  tenantId: string,
  documentId: string,
  values: Partial<NewDocument>,
): Promise<DocumentRow | undefined> {
  const db = requireDb();
  const [updated] = await db
    .update(documents)
    .set(values)
    .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
    .returning();
  return updated;
}

/** Soft delete (FR-DOC-10). Idempotent: already-deleted rows are a no-op. */
export async function softDelete(tenantId: string, documentId: string): Promise<boolean> {
  const db = requireDb();
  const deleted = await db
    .update(documents)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.tenantId, tenantId),
        isNull(documents.deletedAt),
      ),
    )
    .returning({ id: documents.id });
  return deleted.length > 0;
}

export async function restore(tenantId: string, documentId: string): Promise<boolean> {
  const db = requireDb();
  const restored = await db
    .update(documents)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
    .returning({ id: documents.id });
  return restored.length > 0;
}

/** Permanent deletion (FR-DOC-10): rows only, storage cleanup by the caller. */
export async function hardDelete(tenantId: string, documentId: string): Promise<boolean> {
  const db = requireDb();
  const deleted = await db
    .delete(documents)
    .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
    .returning({ id: documents.id, storageKey: documents.storageKey });
  return deleted.length > 0;
}

/** Next version number for a document (FR-DOC-08). */
export async function nextVersion(documentId: string): Promise<number> {
  const db = requireDb();
  const [row] = await db
    .select({ value: count() })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId));
  return (row?.value ?? 0) + 1;
}

export async function insertVersion(values: {
  documentId: string;
  version: number;
  storageKey: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  originalName: string;
  createdBy: string;
}): Promise<void> {
  const db = requireDb();
  await db.insert(documentVersions).values(values);
}

export async function listVersions(documentId: string) {
  const db = requireDb();
  return db
    .select({
      id: documentVersions.id,
      version: documentVersions.version,
      sha256: documentVersions.sha256,
      sizeBytes: documentVersions.sizeBytes,
      mimeType: documentVersions.mimeType,
      originalName: documentVersions.originalName,
      createdAt: documentVersions.createdAt,
    })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
    .orderBy(desc(documentVersions.version));
}

/** Storage keys for every version — used only by purge, never sent to clients. */
export async function listVersionKeys(documentId: string): Promise<string[]> {
  const db = requireDb();
  const rows = await db
    .select({ storageKey: documentVersions.storageKey })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId));
  return rows.map((r) => r.storageKey);
}

/** Cases a document is linked to (for the detail panel). */
export async function listDocumentCases(tenantId: string, documentId: string) {
  const db = requireDb();
  const rows = await db
    .select({ caseId: caseDocuments.caseId, linkedAt: caseDocuments.linkedAt })
    .from(caseDocuments)
    .where(eq(caseDocuments.documentId, documentId));
  if (rows.length === 0) return [];
  const caseIds = rows.map((r) => r.caseId);
  const { cases } = await import('../../db/schema.js');
  const linked = await db
    .select({ id: cases.id, title: cases.title, status: cases.status, caseNumber: cases.caseNumber })
    .from(cases)
    .where(and(eq(cases.tenantId, tenantId), inArray(cases.id, caseIds)));
  return linked;
}

/**
 * Minimal lookup used by the signed-file endpoint, which authenticates with
 * an HMAC token rather than a Bearer header. Returns only what token
 * verification and streaming need — never the extracted text.
 */
export async function findStorageInfo(documentId: string): Promise<{
  id: string;
  tenantId: string;
  storageKey: string;
  mimeType: string;
  originalName: string;
  title: string;
  deletedAt: Date | null;
} | undefined> {
  const db = requireDb();
  const [row] = await db
    .select({
      id: documents.id,
      tenantId: documents.tenantId,
      storageKey: documents.storageKey,
      mimeType: documents.mimeType,
      originalName: documents.originalName,
      title: documents.title,
      deletedAt: documents.deletedAt,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  return row;
}

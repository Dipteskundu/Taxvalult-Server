import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import { canPurgeDocuments, canUpload, isReadOnly } from '../../middleware/rbac.js';
import type { AuthUser } from '../../middleware/auth.js';
import { logger } from '../../config/logger.js';
import type { NewDocument } from '../../db/schema.js';
import {
  buildObjectKey,
  decryptBuffer,
  encryptBuffer,
  getStorageAdapter,
  hashFile,
} from '../../integrations/storage/index.js';
import { getJobQueue } from '../../jobs/queue.js';
import type { UploadedFile } from '../../middleware/upload.js';
import * as repo from './repository.js';
import type { ListDocumentsQuery, UpdateDocumentInput, UploadMetadata } from './schema.js';

/**
 * Document service: upload pipeline, permission checks, storage encryption
 * and audit recording. Extraction itself runs in the background worker.
 */

export interface DocumentView {
  id: string;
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
  status: string;
  statusReason: string | null;
  extractedAt: Date | null;
  hasExtractedText: boolean;
  uploadedBy: string | null;
  uploaderName?: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toView(row: repo.DocumentRow & { uploaderName?: string }): DocumentView {
  // Omit storage internals from every API response.
  const { extractedText, storageKey: _storageKey, tenantId: _tenantId, ...rest } = row as repo.DocumentRow & {
    uploaderName?: string;
    extractedText?: string | null;
  };
  return {
    ...rest,
    hasExtractedText: Boolean(extractedText),
  };
}

// ---------------------------------------------------------------------------
// Upload (FR-DOC-01 .. 05)
// ---------------------------------------------------------------------------

export async function upload(
  actor: AuthUser,
  files: UploadedFile[],
  meta: UploadMetadata,
  ip: string | null,
): Promise<{ documents: DocumentView[]; duplicates: DuplicateWarning[] }> {
  if (isReadOnly(actor.role) || !canUpload(actor.role)) {
    throw ApiError.forbidden('Your role does not allow uploading documents.');
  }

  const adapter = getStorageAdapter();
  const created: DocumentView[] = [];
  const duplicates: DuplicateWarning[] = [];

  for (const file of files) {
    const sha256 = hashFile(file.buffer);

    // Duplicate detection within the tenant (FR-DOC-04)
    const existing = await repo.findByHash(actor.tenantId, sha256);
    if (existing && !meta.allowDuplicate) {
      duplicates.push({
        fileName: file.originalName,
        existingDocumentId: existing.id,
        existingTitle: existing.title,
        message: `${file.originalName} matches an existing document ("${existing.title}"). Upload anyway to keep both.`,
      });
      continue;
    }

    // Placeholder id so the storage key can follow tenant/case/document
    // (SRS 3.4.2). The case segment is '-' until the client links a case.
    const documentId = crypto.randomUUID();
    const storageKey = buildObjectKey(actor.tenantId, meta.caseId ?? null, documentId);

    // Encrypt before the driver ever sees it (NFR-S-01).
    await adapter.put(storageKey, encryptBuffer(file.buffer), {
      contentType: file.mimeType,
    });

    const row = await repo.insertDocument({
      id: documentId,
      tenantId: actor.tenantId,
      title: meta.title?.trim() || stripExtension(file.originalName),
      originalName: file.originalName,
      docType: meta.docType ?? null,
      taxType: meta.taxType ?? null,
      taxYear: meta.taxYear ?? null,
      counterparty: meta.counterparty ?? null,
      tags: meta.tags ?? [],
      confidentiality: meta.confidentiality ?? 'internal',
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256,
      storageKey,
      status: 'pending',
      uploadedBy: actor.id,
    });

    await recordAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: 'document.uploaded',
      entityType: 'document',
      entityId: row.id,
      ip,
      metadata: {
        title: row.title,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType,
        duplicateOf: existing?.id,
      },
    });

    // Queue extraction (SRS 3.2 step 3) and return immediately.
    getJobQueue().enqueue('document.ingest', { documentId: row.id });

    created.push(toView(row));
  }

  // Every skipped duplicate is also worth an audit row (FR-LOG-01).
  for (const dup of duplicates) {
    await recordAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: 'document.duplicate_skipped',
      entityType: 'document',
      entityId: dup.existingDocumentId,
      ip,
      metadata: { fileName: dup.fileName },
    });
  }

  return { documents: created, duplicates };
}

export interface DuplicateWarning {
  fileName: string;
  existingDocumentId: string;
  existingTitle: string;
  message: string;
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

// ---------------------------------------------------------------------------
// Read (FR-DOC-05, FR-DOC-09)
// ---------------------------------------------------------------------------

export async function list(actor: AuthUser, query: ListDocumentsQuery) {
  const { items, total } = await repo.listDocuments(actor.tenantId, query);
  return {
    items: items.map((row) => toView(row as repo.DocumentRow & { uploaderName?: string })),
    total,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function get(actor: AuthUser, documentId: string) {
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');

  const [versions, linkedCases] = await Promise.all([
    repo.listVersions(documentId),
    repo.listDocumentCases(actor.tenantId, documentId),
  ]);

  return {
    document: toView(row),
    versions,
    cases: linkedCases,
  };
}

/**
 * Permission-checked read of the decrypted bytes (FR-DOC-09).
 * Soft-deleted documents are unreadable until restored.
 */
export async function readBytes(actor: AuthUser, documentId: string): Promise<{
  data: Buffer;
  mimeType: string;
  originalName: string;
}> {
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');
  if (row.deletedAt) {
    throw ApiError.notFound('This document is in the restore window and cannot be opened.');
  }

  const adapter = getStorageAdapter();
  let blob: Buffer;
  try {
    blob = await adapter.get(row.storageKey);
  } catch (err) {
    logger.error({ err, documentId }, 'stored file missing');
    throw ApiError.notFound('The stored file could not be located.');
  }

  return {
    data: decryptBuffer(blob),
    mimeType: row.mimeType,
    originalName: row.originalName,
  };
}

// ---------------------------------------------------------------------------
// Update and delete (FR-DOC-05, FR-DOC-10)
// ---------------------------------------------------------------------------

export async function updateMetadata(
  actor: AuthUser,
  documentId: string,
  input: UpdateDocumentInput,
  ip: string | null,
) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const before = await repo.getDocumentById(actor.tenantId, documentId);
  if (!before) throw ApiError.notFound('Document not found in your organization.');

  const updates: Partial<NewDocument> = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) updates.title = input.title;
  if (input.docType !== undefined) updates.docType = input.docType;
  if (input.taxType !== undefined) updates.taxType = input.taxType;
  if (input.taxYear !== undefined) updates.taxYear = input.taxYear;
  if (input.counterparty !== undefined) updates.counterparty = input.counterparty;
  if (input.tags !== undefined) updates.tags = input.tags;
  if (input.confidentiality !== undefined) updates.confidentiality = input.confidentiality;

  const updated = await repo.updateDocumentRow(actor.tenantId, documentId, updates);
  if (!updated) throw ApiError.notFound('Document not found');

  // Diff only the fields the caller actually supplied (for the audit trail).
  const changed: Record<string, unknown> = {};
  const field = <K extends keyof typeof input>(key: K) => {
    const next = input[key];
    if (next === undefined) return;
    const prev = before[key as keyof typeof before];
    if (JSON.stringify(next) !== JSON.stringify(prev)) changed[key] = next;
  };
  field('title');
  field('docType');
  field('taxType');
  field('taxYear');
  field('counterparty');
  field('tags');
  field('confidentiality');

  if (Object.keys(changed).length > 0) {
    await recordAudit({
      tenantId: actor.tenantId,
      userId: actor.id,
      action: 'document.updated',
      entityType: 'document',
      entityId: documentId,
      ip,
      metadata: changed,
    });
  }

  return toView(updated);
}

export async function softDelete(actor: AuthUser, documentId: string, ip: string | null) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');
  if (row.deletedAt) throw ApiError.badRequest('This document is already deleted.');

  await repo.softDelete(actor.tenantId, documentId);
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'document.deleted',
    entityType: 'document',
    entityId: documentId,
    ip,
    metadata: { title: row.title },
  });
  return { deleted: true, restorableUntil: restoreDeadline() };
}

/** Soft-delete window: 30 days, after which only an admin purge remains. */
function restoreDeadline(from: Date = new Date()): Date {
  return new Date(from.getTime() + 30 * 24 * 60 * 60 * 1000);
}

export async function restore(actor: AuthUser, documentId: string, ip: string | null) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');
  if (!row.deletedAt) throw ApiError.badRequest('This document is not deleted.');

  await repo.restore(actor.tenantId, documentId);
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'document.restored',
    entityType: 'document',
    entityId: documentId,
    ip,
    metadata: { title: row.title },
  });
  return { restored: true };
}

/** Permanent deletion (FR-DOC-10): Org Admin only, removes bytes too. */
export async function purge(actor: AuthUser, documentId: string, ip: string | null) {
  if (!canPurgeDocuments(actor.role)) {
    throw ApiError.forbidden('Only an Org Admin can permanently delete documents.');
  }
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');

  // Remove every version's bytes, then the rows (cascade).
  const versionKeys = await repo.listVersionKeys(documentId);
  const adapter = getStorageAdapter();
  const keys = new Set<string>([row.storageKey, ...versionKeys]);
  for (const key of keys) {
    try {
      await adapter.delete(key);
    } catch (err) {
      logger.warn({ err, key }, 'failed to delete stored object during purge');
    }
  }

  await repo.hardDelete(actor.tenantId, documentId);
  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'document.purged',
    entityType: 'document',
    entityId: documentId,
    ip,
    metadata: { title: row.title, sha256: row.sha256 },
  });
  return { purged: true };
}

// ---------------------------------------------------------------------------
// Processing controls (FR-DOC-07)
// ---------------------------------------------------------------------------

export async function retryExtraction(actor: AuthUser, documentId: string, ip: string | null) {
  if (isReadOnly(actor.role)) throw ApiError.forbidden('Your role is read-only.');
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');
  if (row.status === 'processing') {
    throw ApiError.badRequest('This document is already being processed.');
  }

  await repo.updateDocumentRow(actor.tenantId, documentId, {
    status: 'pending',
    statusReason: null,
    updatedAt: new Date(),
  });

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'document.extraction_retried',
    entityType: 'document',
    entityId: documentId,
    ip,
    metadata: { previousStatus: row.status },
  });

  getJobQueue().enqueue('document.ingest', { documentId });
  return { queued: true };
}

// ---------------------------------------------------------------------------
// Versions (FR-DOC-08)
// ---------------------------------------------------------------------------

export async function addVersion(
  actor: AuthUser,
  documentId: string,
  file: UploadedFile,
  ip: string | null,
) {
  if (isReadOnly(actor.role) || !canUpload(actor.role)) {
    throw ApiError.forbidden('Your role does not allow uploading documents.');
  }
  const row = await repo.getDocumentById(actor.tenantId, documentId);
  if (!row) throw ApiError.notFound('Document not found in your organization.');
  if (row.deletedAt) throw ApiError.badRequest('Restore this document before adding a version.');

  const sha256 = hashFile(file.buffer);
  const version = await repo.nextVersion(documentId);

  // New versions get a new storage key; earlier bytes are never overwritten
  // (SRS 7.2 "Files are never overwritten").
  const storageKey = `${row.storageKey}.v${version}`;
  await getStorageAdapter().put(storageKey, encryptBuffer(file.buffer), {
    contentType: file.mimeType,
  });

  await repo.insertVersion({
    documentId,
    version,
    storageKey,
    sha256,
    sizeBytes: file.sizeBytes,
    mimeType: file.mimeType,
    originalName: file.originalName,
    createdBy: actor.id,
  });

  // The newest version becomes the active object; re-queue extraction.
  await repo.updateDocumentRow(actor.tenantId, documentId, {
    storageKey,
    sha256,
    sizeBytes: file.sizeBytes,
    mimeType: file.mimeType,
    status: 'pending',
    statusReason: null,
    extractedText: null,
    extractedAt: null,
    updatedAt: new Date(),
  });

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'document.version_added',
    entityType: 'document',
    entityId: documentId,
    ip,
    metadata: { version, originalName: file.originalName, sizeBytes: file.sizeBytes },
  });

  getJobQueue().enqueue('document.ingest', { documentId });
  return { version };
}

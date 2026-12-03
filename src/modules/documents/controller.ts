import type { Request, Response } from 'express';
import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import { logger } from '../../config/logger.js';
import { handleUpload, validateUploads } from '../../middleware/upload.js';
import { validatedQuery } from '../../middleware/validate.js';
import { signDocumentFile, verifyDocumentFile } from '../../utils/signed-url.js';
import { decryptBuffer, getStorageAdapter } from '../../integrations/storage/index.js';
import * as documentsRepo from './repository.js';
import * as service from './service.js';
import type { ListDocumentsQuery, UpdateDocumentInput, UploadMetadata } from './schema.js';

function actor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/** Parse the multipart metadata fields (all arrive as strings). */
function readMetadata(req: Request): UploadMetadata {
  const body = (req.body ?? {}) as Record<string, unknown>;
  return {
    title: typeof body.title === 'string' ? body.title : undefined,
    docType: (body.docType as UploadMetadata['docType']) ?? undefined,
    taxType: (body.taxType as UploadMetadata['taxType']) ?? undefined,
    taxYear: (body.taxYear as UploadMetadata['taxYear']) ?? undefined,
    counterparty: typeof body.counterparty === 'string' ? body.counterparty : undefined,
    tags: (body.tags as UploadMetadata['tags']) ?? undefined,
    confidentiality: (body.confidentiality as UploadMetadata['confidentiality']) ?? undefined,
    caseId: typeof body.caseId === 'string' ? body.caseId : undefined,
    allowDuplicate:
      body.allowDuplicate === true || body.allowDuplicate === 'true' ? true : undefined,
  };
}

/** GET /api/v1/documents - list with filters (FR-DOC-05). */
export async function listDocuments(req: Request, res: Response): Promise<void> {
  const query = validatedQuery<ListDocumentsQuery>(req);
  res.json(await service.list(actor(req), query));
}

/** POST /api/v1/documents - multipart upload (FR-DOC-01/02/03/04). */
export async function uploadDocuments(req: Request, res: Response): Promise<void> {
  const auth = actor(req);

  await handleUpload(req, res);
  const files = validateUploads(req);
  const meta = readMetadata(req);

  const result = await service.upload(auth, files, meta, req.ip ?? null);

  // 201 when everything landed; 200 with warnings when duplicates were held back.
  const status = result.duplicates.length > 0 && result.documents.length === 0 ? 409 : 201;
  res.status(status).json({
    documents: result.documents,
    duplicates: result.duplicates,
    queued: result.documents.length,
  });
}

/** GET /api/v1/documents/:id - metadata, versions and linked cases. */
export async function getDocument(req: Request, res: Response): Promise<void> {
  res.json(await service.get(actor(req), String(req.params.id ?? '')));
}

/** PATCH /api/v1/documents/:id - metadata edit (FR-DOC-05). */
export async function updateDocument(req: Request, res: Response): Promise<void> {
  const input = req.body as UpdateDocumentInput;
  const updated = await service.updateMetadata(
    actor(req),
    String(req.params.id ?? ''),
    input,
    req.ip ?? null,
  );
  res.json({ document: updated });
}

/** DELETE /api/v1/documents/:id - soft delete (FR-DOC-10). */
export async function deleteDocument(req: Request, res: Response): Promise<void> {
  res.json(await service.softDelete(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** POST /api/v1/documents/:id/restore - restore from the delete window. */
export async function restoreDocument(req: Request, res: Response): Promise<void> {
  res.json(await service.restore(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** DELETE /api/v1/documents/:id/permanent - admin purge (FR-DOC-10). */
export async function purgeDocument(req: Request, res: Response): Promise<void> {
  res.json(await service.purge(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** POST /api/v1/documents/:id/retry - re-queue extraction (FR-DOC-07). */
export async function retryDocument(req: Request, res: Response): Promise<void> {
  res.json(await service.retryExtraction(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** POST /api/v1/documents/:id/versions - upload a new version (FR-DOC-08). */
export async function addDocumentVersion(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  await handleUpload(req, res);
  const files = validateUploads(req);
  if (files.length !== 1) {
    throw ApiError.badRequest('Upload exactly one file for a new version.');
  }
  const result = await service.addVersion(
    auth,
    String(req.params.id ?? ''),
    files[0]!,
    req.ip ?? null,
  );
  res.status(201).json(result);
}

/** GET /api/v1/documents/:id/signed-url - 5-minute URL for preview (NFR-S-04). */
export async function signedUrl(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const documentId = String(req.params.id ?? '');
  const inline = req.query.disposition === 'inline';

  // Permission check happens here, before any token is minted.
  const { document } = await service.get(auth, documentId);
  if (document.deletedAt) {
    throw ApiError.notFound('This document is deleted and cannot be opened.');
  }

  const signed = signDocumentFile(documentId, auth.tenantId);
  await recordAudit({
    tenantId: auth.tenantId,
    userId: auth.id,
    action: inline ? 'document.viewed' : 'document.download_requested',
    entityType: 'document',
    entityId: documentId,
    ip: req.ip ?? null,
    metadata: { title: document.title },
  });

  res.json({ ...signed, disposition: inline ? 'inline' : 'attachment' });
}

/**
 * GET /api/v1/documents/:id/file?exp=&sig= - streams the decrypted bytes.
 *
 * Deliberately NOT behind `requireAuth`: the HMAC token is the credential
 * (browsers cannot send a Bearer header on `<img>`/`<iframe>` requests).
 * The token is bound to this document *and* its tenant, so possession of one
 * signed URL never exposes another tenant's data (NFR-S-02, NFR-S-04).
 */
export async function streamFile(req: Request, res: Response): Promise<void> {
  const documentId = String(req.params.id ?? '');
  const exp = Number.parseInt(String(req.query.exp ?? ''), 10);
  const sig = String(req.query.sig ?? '');

  const info = await documentsRepo.findStorageInfo(documentId);
  if (!info) throw ApiError.notFound('Document not found.');
  if (!verifyDocumentFile(documentId, info.tenantId, exp, sig)) {
    throw ApiError.forbidden('This download link is invalid or has expired.');
  }
  if (info.deletedAt) {
    throw ApiError.notFound('This document is deleted and cannot be opened.');
  }

  const adapter = getStorageAdapter();
  let blob: Buffer;
  try {
    blob = await adapter.get(info.storageKey);
  } catch (err) {
    logger.error({ err, documentId }, 'stored file missing during signed download');
    throw ApiError.notFound('The stored file could not be located.');
  }

  const data = decryptBuffer(blob);
  const disposition = req.query.disposition === 'inline' ? 'inline' : 'attachment';

  // Signed reads are still part of the audit trail (FR-LOG-01).
  await recordAudit({
    tenantId: info.tenantId,
    userId: null,
    action: disposition === 'inline' ? 'document.viewed' : 'document.downloaded',
    entityType: 'document',
    entityId: documentId,
    ip: req.ip ?? null,
    metadata: { via: 'signed_url', title: info.title },
  });

  res.setHeader('Content-Type', info.mimeType);
  res.setHeader('Content-Length', String(data.length));
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${encodeURIComponent(info.originalName)}"`,
  );
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).end(data);
}

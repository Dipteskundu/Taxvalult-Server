import type { Request, Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { auditLogs } from '../../db/schema.js';
import { ApiError } from '../../utils/errors.js';
import { validatedQuery } from '../../middleware/validate.js';
import * as service from './service.js';
import type { CreateCaseInput, LinkDocumentsInput, ListCasesQuery, UpdateCaseInput } from './schema.js';

function actor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/** GET /api/v1/cases - list with filters (FR-CASE-01). */
export async function listCases(req: Request, res: Response): Promise<void> {
  const query = validatedQuery<ListCasesQuery>(req);
  res.json(await service.list(actor(req), query));
}

/** POST /api/v1/cases - create (FR-CASE-01). */
export async function createCase(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCaseInput;
  const created = await service.create(actor(req), input, req.ip ?? null);
  res.status(201).json({ case: created });
}

/** GET /api/v1/cases/:id - detail with linked documents and timeline. */
export async function getCase(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const caseId = String(req.params.id ?? '');
  const detail = await service.get(auth, caseId);

  // Timeline (FR-CASE-04) is derived from the audit trail for this entity.
  const db = requireDb();
  const events = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      userId: auditLogs.userId,
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.tenantId, auth.tenantId), eq(auditLogs.entityId, caseId)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(50);

  res.json({
    ...detail,
    timeline: events.map((e) => ({
      id: e.id,
      action: e.action,
      metadata: e.metadata,
      createdAt: e.createdAt,
      actorId: e.userId,
    })),
  });
}

/** PATCH /api/v1/cases/:id - edit fields and/or status (FR-CASE-01/02/06). */
export async function updateCase(req: Request, res: Response): Promise<void> {
  const input = req.body as UpdateCaseInput;
  const updated = await service.update(
    actor(req),
    String(req.params.id ?? ''),
    input,
    req.ip ?? null,
  );
  res.json({ case: updated });
}

/** POST /api/v1/cases/:id/documents - link documents (FR-CASE-03). */
export async function linkDocuments(req: Request, res: Response): Promise<void> {
  const input = req.body as LinkDocumentsInput;
  const result = await service.linkDocuments(
    actor(req),
    String(req.params.id ?? ''),
    input.documentIds,
    req.ip ?? null,
  );
  res.json(result);
}

/** DELETE /api/v1/cases/:id/documents/:documentId - unlink. */
export async function unlinkDocument(req: Request, res: Response): Promise<void> {
  const result = await service.unlinkDocument(
    actor(req),
    String(req.params.id ?? ''),
    String(req.params.documentId ?? ''),
    req.ip ?? null,
  );
  res.json(result);
}

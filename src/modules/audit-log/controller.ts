import type { Request, Response } from 'express';
import { and, count, desc, eq, gte, lte } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { auditLogs, users } from '../../db/schema.js';
import { ApiError } from '../../utils/errors.js';
import { validatedQuery } from '../../middleware/validate.js';
import { buildManifest, manifestToCsv, zipPlaceholder } from '../../utils/manifest.js';
import type { AuditLogQuery, ExportCsvQuery, ExportZipQuery } from './schema.js';

/**
 * GET /api/v1/audit-logs (FR-LOG-01/03). Admin only, tenant-scoped.
 * Append-only: this endpoint reads; no code path updates or deletes rows.
 */
export async function listAuditLogs(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const query = validatedQuery<AuditLogQuery>(req);
  const db = requireDb();

  const conditions = [eq(auditLogs.tenantId, user.tenantId)];
  if (query.action) conditions.push(eq(auditLogs.action, query.action));
  if (query.userId) conditions.push(eq(auditLogs.userId, query.userId));
  if (query.from) conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
  if (query.to) conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
  const where = and(...conditions);

  const [totalRow] = await db.select({ value: count() }).from(auditLogs).where(where);

  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      ip: auditLogs.ip,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      actorId: auditLogs.userId,
      actorName: users.name,
      actorEmail: users.email,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(where)
    .orderBy(desc(auditLogs.createdAt))
    .limit(query.limit)
    .offset(query.offset);

  res.json({
    items: rows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      ip: row.ip,
      metadata: row.metadata,
      createdAt: row.createdAt,
      actor: row.actorName
        ? { id: row.actorId, name: row.actorName, email: row.actorEmail }
        : null,
    })),
    total: totalRow?.value ?? 0,
    limit: query.limit,
    offset: query.offset,
  });
}

export async function exportAuditCsv(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const query = validatedQuery<ExportCsvQuery>(req);
  const db = requireDb();

  const conditions = [eq(auditLogs.tenantId, user.tenantId)];
  if (query.action) conditions.push(eq(auditLogs.action, query.action));
  if (query.userId) conditions.push(eq(auditLogs.userId, query.userId));
  if (query.from) conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
  if (query.to) conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
  const where = and(...conditions);

  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      ip: auditLogs.ip,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      actorId: auditLogs.userId,
      actorName: users.name,
      actorEmail: users.email,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(where)
    .orderBy(desc(auditLogs.createdAt));

  const manifest = buildManifest(rows.map((row) => ({
    id: row.id.toString(),
    action: row.action,
    entityType: row.entityType ?? 'unknown',
    entityId: row.entityId ?? 'unknown',
  })));

  const csvContent = manifestToCsv(manifest);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="audit-export.csv"');
  res.status(200).end(csvContent);
}

export async function exportEvidencePackZip(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const query = validatedQuery<ExportZipQuery>(req);
  const db = requireDb();

  const conditions = [eq(auditLogs.tenantId, user.tenantId)];
  if (query.from) conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
  if (query.to) conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
  if (query.entityType) conditions.push(eq(auditLogs.entityType, query.entityType));
  if (query.entityId) conditions.push(eq(auditLogs.entityId, query.entityId));
  const where = and(...conditions);

  const auditEntries = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      ip: auditLogs.ip,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(where)
    .orderBy(desc(auditLogs.createdAt));

  const manifest = buildManifest(auditEntries.map((entry) => ({
    id: entry.id.toString(),
    action: entry.action,
    entityType: entry.entityType ?? 'unknown',
    entityId: entry.entityId ?? 'unknown',
  })));

  const zipContent = zipPlaceholder(manifest);

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="evidence-pack.zip"');
  res.status(200).end(zipContent);
}
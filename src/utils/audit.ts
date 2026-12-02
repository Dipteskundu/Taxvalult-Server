import type { Request } from 'express';
import { auditLogs } from '../db/schema.js';
import { getDb } from '../db/client.js';
import { logger } from '../config/logger.js';

export interface AuditEntry {
  tenantId?: string | null;
  userId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Appends one row to the audit trail (FR-LOG-01). Never throws: a failed log
 * write must not break the user action being recorded.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    const db = getDb();
    if (!db) return; // degraded mode without DATABASE_URL
    await db.insert(auditLogs).values({
      tenantId: entry.tenantId ?? null,
      userId: entry.userId ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch (err) {
    logger.warn({ err, action: entry.action }, 'failed to write audit log');
  }
}

/** Build an audit entry from the request's authenticated user and transport info. */
export function auditFromRequest(
  req: Request,
  action: string,
  extra: Partial<AuditEntry> = {},
): AuditEntry {
  return {
    tenantId: req.user?.tenantId ?? null,
    userId: req.user?.id ?? null,
    action,
    ip: req.ip ?? null,
    userAgent: req.headers['user-agent'] ?? null,
    ...extra,
  };
}

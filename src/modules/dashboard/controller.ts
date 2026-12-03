import type { Request, Response } from 'express';
import { and, count, desc, eq, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { auditLogs, cases, documents, users } from '../../db/schema.js';
import { ApiError } from '../../utils/errors.js';

/**
 * GET /api/v1/dashboard/summary (FR-DASH-01, partial for Phase 1).
 * Returns counts the signed-in user is allowed to see for their tenant.
 */
export async function summary(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) throw ApiError.unauthorized();
  const db = requireDb();
  const tenantId = user.tenantId;

  const [userCountRow] = await db
    .select({ value: count() })
    .from(users)
    .where(eq(users.tenantId, tenantId));

  const [activityRow] = await db
    .select({ value: count() })
    .from(auditLogs)
    .where(eq(auditLogs.tenantId, tenantId));

  const recentActivity = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      createdAt: auditLogs.createdAt,
      actorName: users.name,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(eq(auditLogs.tenantId, tenantId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(8);

  const [activeMembersRow] = await db
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.status, 'active')));

  // --- Vault counts (FR-DASH-01): real values since Slice A ---
  const [openCasesRow] = await db
    .select({ value: count() })
    .from(cases)
    .where(
      and(
        eq(cases.tenantId, tenantId),
        // "Open" excludes terminal states; reopened counts as open work.
        eq(cases.status, 'open'),
      ),
    );

  // Deadlines inside the next 30 days on live cases.
  const now = new Date();
  const horizon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const [deadlinesRow] = await db
    .select({ value: count() })
    .from(cases)
    .where(
      and(
        eq(cases.tenantId, tenantId),
        isNotNull(cases.deadline),
        gte(cases.deadline, now),
        lte(cases.deadline, horizon),
      ),
    );

  const [documentsRow] = await db
    .select({ value: count() })
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), isNull(documents.deletedAt)));

  const [failuresRow] = await db
    .select({ value: count() })
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, tenantId),
        isNull(documents.deletedAt),
        eq(documents.status, 'failed'),
      ),
    );

  res.json({
    tenantId,
    counts: {
      teamMembers: userCountRow?.value ?? 0,
      activeMembers: activeMembersRow?.value ?? 0,
      auditEvents: activityRow?.value ?? 0,
      openCases: openCasesRow?.value ?? 0,
      upcomingDeadlines: deadlinesRow?.value ?? 0,
      documents: documentsRow?.value ?? 0,
      processingFailures: failuresRow?.value ?? 0,
    },
    recentActivity: recentActivity.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entityType,
      createdAt: row.createdAt,
      actor: row.actorName ?? 'System',
    })),
    generatedAt: new Date().toISOString(),
    phase: 1,
  });
}

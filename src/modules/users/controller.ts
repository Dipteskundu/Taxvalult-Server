import type { Request, Response } from 'express';
import { and, count, eq, or, ilike } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import { validatedQuery } from '../../middleware/validate.js';
import type { ListUsersQuery, UpdateUserInput } from './schema.js';

/** GET /api/v1/users - list tenant members (FR-ORG-02). Admin only, tenant-scoped. */
export async function listUsers(req: Request, res: Response): Promise<void> {
  const auth = req.user;
  if (!auth) throw ApiError.unauthorized();
  const query = validatedQuery<ListUsersQuery>(req);
  const db = requireDb();

  const conditions = [eq(users.tenantId, auth.tenantId)];
  if (query.status) conditions.push(eq(users.status, query.status));
  if (query.search) {
    const pattern = `%${query.search}%`;
    conditions.push(or(ilike(users.name, pattern), ilike(users.email, pattern))!);
  }
  const where = and(...conditions);

  const [totalRow] = await db.select({ value: count() }).from(users).where(where);
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
      emailVerifiedAt: users.emailVerifiedAt,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(where)
    .orderBy(users.name)
    .limit(query.limit)
    .offset(query.offset);

  res.json({
    items: rows.map((row) => ({ ...row, emailVerified: row.emailVerifiedAt !== null })),
    total: totalRow?.value ?? 0,
    limit: query.limit,
    offset: query.offset,
  });
}

/** PATCH /api/v1/users/:id - change role or status (FR-ORG-02). Admin only. */
export async function updateUser(req: Request, res: Response): Promise<void> {
  const auth = req.user;
  if (!auth) throw ApiError.unauthorized();
  const targetId = String(req.params.id ?? '');
  const input = req.body as UpdateUserInput;
  const db = requireDb();

  if (targetId === auth.id) {
    throw ApiError.badRequest('You cannot change your own role or status.');
  }

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, targetId), eq(users.tenantId, auth.tenantId)))
    .limit(1);
  if (!target) throw ApiError.notFound('User not found in your organization.');

  const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
  if (input.role) updates.role = input.role;
  if (input.status) updates.status = input.status;

  const [updated] = await db
    .update(users)
    .set(updates)
    .where(eq(users.id, targetId))
    .returning({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
    });
  if (!updated) throw ApiError.notFound('User not found');

  await recordAudit({
    tenantId: auth.tenantId,
    userId: auth.id,
    action: 'user.updated',
    entityType: 'user',
    entityId: targetId,
    ip: req.ip ?? null,
    metadata: {
      role: input.role ?? undefined,
      status: input.status ?? undefined,
      previousRole: target.role,
      previousStatus: target.status,
    },
  });

  res.json({ user: updated });
}

/** Guards used by future modules; exported for tests. */
export function canModifyUser(actorRole: string, targetRole: string): boolean {
  if (actorRole === 'system_admin') return true;
  if (actorRole === 'org_admin') return targetRole !== 'system_admin';
  return false;
}

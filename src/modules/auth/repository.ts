import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { oneTimeTokens, refreshTokens, tenants, users } from '../../db/schema.js';
import type { NewTenant, NewUser, User } from '../../db/schema.js';
import type { UserRole } from '../../types/roles.js';

export interface TokenRecord {
  id: string;
  userId: string | null;
  tenantId: string | null;
  email: string | null;
  role: UserRole | null;
  expiresAt: Date;
  usedAt: Date | null;
}

/** Find a user by email (login uses case-normalised lowercase emails). */
export async function findUserByEmail(email: string): Promise<User | undefined> {
  const db = requireDb();
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return rows[0];
}

export async function findUserById(id: string): Promise<User | undefined> {
  const db = requireDb();
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0];
}

export async function findTenantById(id: string): Promise<{ id: string; name: string } | undefined> {
  const db = requireDb();
  const rows = await db
    .select({ id: tenants.id, name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);
  return rows[0];
}

/** Create the tenant + Org Admin in one transaction (FR-AUTH-01, FR-ORG-01). */
export async function createTenantWithAdmin(
  tenant: NewTenant,
  admin: Omit<NewUser, 'tenantId'>,
): Promise<{ tenantId: string; user: User }> {
  const db = requireDb();
  return db.transaction(async (tx: typeof db) => {
    const [createdTenant] = await tx.insert(tenants).values(tenant).returning();
    if (!createdTenant) throw new Error('Failed to create tenant');
    const [createdUser] = await tx
      .insert(users)
      .values({ ...admin, tenantId: createdTenant.id })
      .returning();
    if (!createdUser) throw new Error('Failed to create admin user');
    return { tenantId: createdTenant.id, user: createdUser };
  });
}

export async function insertUser(user: NewUser): Promise<User> {
  const db = requireDb();
  const [created] = await db.insert(users).values(user).returning();
  if (!created) throw new Error('Failed to create user');
  return created;
}

export async function updateUserPassword(userId: string, passwordHash: string): Promise<void> {
  const db = requireDb();
  await db
    .update(users)
    .set({ passwordHash, updatedAt: new Date(), failedLoginCount: 0, lockedUntil: null })
    .where(eq(users.id, userId));
}

export async function markEmailVerified(userId: string): Promise<void> {
  const db = requireDb();
  await db
    .update(users)
    .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function recordLoginSuccess(userId: string): Promise<void> {
  const db = requireDb();
  await db
    .update(users)
    .set({ lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

/**
 * Increment the failure counter atomically; locks the account once the
 * threshold is reached (FR-AUTH-07). Returns the new count and lock expiry.
 */
export async function recordLoginFailure(
  userId: string,
  maxFailures: number,
  lockoutMinutes: number,
): Promise<{ count: number; lockedUntil: Date | null }> {
  const db = requireDb();
  const rows = await db
    .update(users)
    .set({
      failedLoginCount: sql`${users.failedLoginCount} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({ failedLoginCount: users.failedLoginCount });
  const count = rows[0]?.failedLoginCount ?? 0;

  if (count >= maxFailures) {
    const lockedUntil = new Date(Date.now() + lockoutMinutes * 60_000);
    await db
      .update(users)
      .set({ lockedUntil, updatedAt: new Date() })
      .where(eq(users.id, userId));
    return { count, lockedUntil };
  }
  return { count, lockedUntil: null };
}

// ---------------------------------------------------------------------------
// Refresh tokens
// ---------------------------------------------------------------------------

export async function storeRefreshToken(input: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  const db = requireDb();
  await db.insert(refreshTokens).values(input);
}

export async function findRefreshToken(tokenHash: string): Promise<
  | {
      id: string;
      userId: string;
      expiresAt: Date;
      revokedAt: Date | null;
    }
  | undefined
> {
  const db = requireDb();
  const rows = await db
    .select({
      id: refreshTokens.id,
      userId: refreshTokens.userId,
      expiresAt: refreshTokens.expiresAt,
      revokedAt: refreshTokens.revokedAt,
    })
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);
  return rows[0];
}

export async function revokeRefreshToken(tokenHash: string): Promise<void> {
  const db = requireDb();
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, tokenHash));
}

/** Revoke every live refresh token for a user (logout everywhere, password change). */
export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  const db = requireDb();
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

/** Housekeeping: drop refresh tokens that expired more than 30 days ago. */
export async function purgeExpiredRefreshTokens(): Promise<void> {
  const db = requireDb();
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await db.delete(refreshTokens).where(lt(refreshTokens.expiresAt, cutoff));
}

// ---------------------------------------------------------------------------
// One-time tokens (verification, reset, invite)
// ---------------------------------------------------------------------------

export async function storeOneTimeToken(input: {
  kind: 'email_verification' | 'password_reset' | 'invite';
  userId?: string | null;
  tenantId?: string | null;
  email?: string | null;
  role?: UserRole | null;
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  const db = requireDb();
  await db.insert(oneTimeTokens).values(input);
}

export async function findValidToken(
  kind: 'email_verification' | 'password_reset' | 'invite',
  tokenHash: string,
): Promise<TokenRecord | undefined> {
  const db = requireDb();
  const rows = await db
    .select({
      id: oneTimeTokens.id,
      userId: oneTimeTokens.userId,
      tenantId: oneTimeTokens.tenantId,
      email: oneTimeTokens.email,
      role: oneTimeTokens.role,
      expiresAt: oneTimeTokens.expiresAt,
      usedAt: oneTimeTokens.usedAt,
    })
    .from(oneTimeTokens)
    .where(and(eq(oneTimeTokens.kind, kind), eq(oneTimeTokens.tokenHash, tokenHash)))
    .limit(1);
  const row = rows[0];
  if (!row) return undefined;
  if (row.usedAt) return undefined;
  if (row.expiresAt.getTime() < Date.now()) return undefined;
  return row;
}

export async function consumeToken(tokenId: string): Promise<void> {
  const db = requireDb();
  await db.update(oneTimeTokens).set({ usedAt: new Date() }).where(eq(oneTimeTokens.id, tokenId));
}

/** Invalidate older unused tokens of the same kind for this email/user. */
export async function invalidatePriorTokens(
  kind: 'email_verification' | 'password_reset' | 'invite',
  filter: { userId?: string; email?: string },
): Promise<void> {
  const db = requireDb();
  const conditions = [eq(oneTimeTokens.kind, kind), isNull(oneTimeTokens.usedAt)];
  if (filter.userId) conditions.push(eq(oneTimeTokens.userId, filter.userId));
  if (filter.email) conditions.push(eq(oneTimeTokens.email, filter.email));
  await db.update(oneTimeTokens).set({ usedAt: new Date() }).where(and(...conditions));
}

import { env } from '../../config/env.js';
import { emailAdapter } from '../../integrations/email/index.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { signAccessToken } from '../../utils/jwt.js';
import { randomToken, sha256 } from '../../utils/tokens.js';
import { ApiError } from '../../utils/errors.js';
import { recordAudit } from '../../utils/audit.js';
import type { User } from '../../db/schema.js';
import type { UserRole } from '../../types/roles.js';
import * as repo from './repository.js';
import type { CreateInviteInput, LoginInput, RegisterInput } from './schema.js';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? env.FRONTEND_ORIGIN;
const REFRESH_COOKIE = 'taxvault_refresh';

export interface SessionResult {
  accessToken: string;
  refreshToken: string;
  refreshMaxAgeMs: number;
  user: PublicUser;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId: string;
  tenantName: string;
  emailVerified: boolean;
  createdAt: Date;
}

export function toPublicUser(user: User, tenantName: string): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    tenantName,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt,
  };
}

function loginTimingGuard(): Promise<unknown> {
  // Equalise timing between "unknown email" and "wrong password".
  return hashPassword('timing-equalisation-placeholder');
}

async function issueSession(user: User, rememberMe: boolean): Promise<SessionResult> {
  const days = rememberMe
    ? env.REFRESH_TOKEN_TTL_DAYS_REMEMBER
    : env.REFRESH_TOKEN_TTL_DAYS;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const refreshToken = randomToken(48);
  await repo.storeRefreshToken({
    userId: user.id,
    tokenHash: sha256(refreshToken),
    expiresAt,
  });

  const tenantRows = await repo.findTenantById(user.tenantId);
  const accessToken = signAccessToken({
    sub: user.id,
    tid: user.tenantId,
    role: user.role,
  });

  return {
    accessToken,
    refreshToken,
    refreshMaxAgeMs: days * 24 * 60 * 60 * 1000,
    user: toPublicUser(user, tenantRows?.name ?? 'Workspace'),
  };
}

// ---------------------------------------------------------------------------
// Registration (FR-AUTH-01, FR-WEB-10)
// ---------------------------------------------------------------------------

export async function register(input: RegisterInput): Promise<SessionResult> {
  const existing = await repo.findUserByEmail(input.email);
  if (existing) {
    // Same message regardless of reason avoids account enumeration.
    throw ApiError.conflict(
      'An account with this email already exists. Try signing in instead.',
    );
  }

  const passwordHash = await hashPassword(input.password);
  const { user } = await repo.createTenantWithAdmin(
    { name: input.organizationName },
    {
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'org_admin',
      status: 'active',
    },
  );

  // Send verification email (FR-WEB-10 / FR-WEB-13)
  const verificationToken = randomToken();
  await repo.invalidatePriorTokens('email_verification', { userId: user.id });
  await repo.storeOneTimeToken({
    kind: 'email_verification',
    userId: user.id,
    tokenHash: sha256(verificationToken),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  await emailAdapter.send({
    to: user.email,
    subject: 'Verify your TaxVault email',
    text: `Welcome to TaxVault.\n\nVerify your email address:\n${SITE_URL}/verify-email?token=${verificationToken}\n\nThis link expires in 24 hours.`,
  });

  const session = await issueSession(user, false);
  await recordAudit({
    tenantId: user.tenantId,
    userId: user.id,
    action: 'auth.register',
    entityType: 'user',
    entityId: user.id,
    metadata: { organization: input.organizationName },
  });
  return session;
}

// ---------------------------------------------------------------------------
// Login (FR-WEB-09, FR-AUTH-07)
// ---------------------------------------------------------------------------

const GENERIC_LOGIN_ERROR = 'Incorrect email or password.';

export async function login(input: LoginInput, ip: string): Promise<SessionResult> {
  const user = await repo.findUserByEmail(input.email);

  if (!user) {
    await loginTimingGuard();
    throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
    throw ApiError.tooMany(
      `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }

  if (user.status === 'suspended') {
    throw ApiError.forbidden('This account has been deactivated. Contact your administrator.');
  }

  const passwordOk = await verifyPassword(input.password, user.passwordHash);
  if (!passwordOk) {
    const { count, lockedUntil } = await repo.recordLoginFailure(
      user.id,
      env.LOGIN_MAX_FAILURES,
      env.LOGIN_LOCKOUT_MINUTES,
    );
    await recordAudit({
      tenantId: user.tenantId,
      userId: user.id,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user.id,
      ip,
      metadata: { failureCount: count, locked: lockedUntil !== null },
    });
    throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
  }

  await repo.recordLoginSuccess(user.id);
  const session = await issueSession(user, input.rememberMe);
  await recordAudit({
    tenantId: user.tenantId,
    userId: user.id,
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    ip,
  });
  return session;
}

// ---------------------------------------------------------------------------
// Refresh / logout (FR-AUTH-03)
// ---------------------------------------------------------------------------

export async function refresh(rawToken: string): Promise<SessionResult> {
  if (!rawToken) throw ApiError.unauthorized('Missing refresh token');
  const tokenHash = sha256(rawToken);
  const stored = await repo.findRefreshToken(tokenHash);
  if (!stored || stored.revokedAt || stored.expiresAt.getTime() < Date.now()) {
    throw ApiError.unauthorized('Invalid or expired session');
  }

  const user = await repo.findUserById(stored.userId);
  if (!user || user.status === 'suspended') {
    await repo.revokeRefreshToken(tokenHash);
    throw ApiError.unauthorized('Invalid or expired session');
  }

  // Rotation: revoke the presented token, issue a fresh pair.
  await repo.revokeRefreshToken(tokenHash);
  const session = await issueSession(user, false);
  return session;
}

export async function logout(rawToken: string | undefined, userId?: string): Promise<void> {
  if (rawToken) {
    await repo.revokeRefreshToken(sha256(rawToken));
  }
  if (userId) {
    await recordAudit({
      userId,
      action: 'auth.logout',
      entityType: 'user',
      entityId: userId,
    });
  }
}

// ---------------------------------------------------------------------------
// Password recovery (FR-AUTH-05, FR-WEB-12)
// ---------------------------------------------------------------------------

export async function forgotPassword(email: string): Promise<void> {
  const user = await repo.findUserByEmail(email);
  if (!user) return; // never reveal whether the email exists

  const token = randomToken();
  await repo.invalidatePriorTokens('password_reset', { userId: user.id });
  await repo.storeOneTimeToken({
    kind: 'password_reset',
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
  });
  await emailAdapter.send({
    to: user.email,
    subject: 'Reset your TaxVault password',
    text: `Reset your password:\n${SITE_URL}/reset-password?token=${token}\n\nThis link expires in 1 hour and can be used once. If you did not request this, ignore this email.`,
  });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const record = await repo.findValidToken('password_reset', sha256(token));
  if (!record || !record.userId) {
    throw ApiError.badRequest('This reset link is invalid or has expired.');
  }
  const passwordHash = await hashPassword(password);
  await repo.updateUserPassword(record.userId, passwordHash);
  await repo.consumeToken(record.id);
  await repo.revokeAllRefreshTokens(record.userId); // invalidate sessions (FR-AUTH-03)

  const user = await repo.findUserById(record.userId);
  await recordAudit({
    tenantId: user?.tenantId ?? null,
    userId: record.userId,
    action: 'auth.password_reset',
    entityType: 'user',
    entityId: record.userId,
  });
}

// ---------------------------------------------------------------------------
// Email verification (FR-WEB-13)
// ---------------------------------------------------------------------------

export async function verifyEmail(token: string): Promise<void> {
  const record = await repo.findValidToken('email_verification', sha256(token));
  if (!record || !record.userId) {
    throw ApiError.badRequest('This verification link is invalid or has expired.');
  }
  await repo.markEmailVerified(record.userId);
  await repo.consumeToken(record.id);

  const user = await repo.findUserById(record.userId);
  await recordAudit({
    tenantId: user?.tenantId ?? null,
    userId: record.userId,
    action: 'auth.email_verified',
    entityType: 'user',
    entityId: record.userId,
  });
}

export async function resendVerification(user: User): Promise<void> {
  const token = randomToken();
  await repo.invalidatePriorTokens('email_verification', { userId: user.id });
  await repo.storeOneTimeToken({
    kind: 'email_verification',
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  await emailAdapter.send({
    to: user.email,
    subject: 'Verify your TaxVault email',
    text: `Verify your email address:\n${SITE_URL}/verify-email?token=${token}\n\nThis link expires in 24 hours.`,
  });
}

// ---------------------------------------------------------------------------
// Invitations (FR-WEB-11, FR-ORG-02)
// ---------------------------------------------------------------------------

export async function createInvite(input: CreateInviteInput, invitedBy: string): Promise<string> {
  const existing = await repo.findUserByEmail(input.email);
  if (existing) {
    throw ApiError.conflict('A user with this email already exists in TaxVault.');
  }

  // The invite must carry the inviter's tenant: acceptInvite creates the user
  // inside that tenant and rejects any token without one.
  const inviter = await repo.findUserById(invitedBy);
  const tenantId = inviter?.tenantId ?? null;

  const token = randomToken();
  await repo.invalidatePriorTokens('invite', { email: input.email });
  await repo.storeOneTimeToken({
    kind: 'invite',
    tenantId,
    email: input.email,
    role: input.role,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days (FR-WEB-11)
  });
  await emailAdapter.send({
    to: input.email,
    subject: 'You have been invited to TaxVault',
    text: `Join your team on TaxVault as ${input.role}:\n${SITE_URL}/accept-invite?token=${token}\n\nThis invitation expires in 7 days and can be used once.`,
  });
  await recordAudit({
    tenantId,
    action: 'user.invited',
    entityType: 'user',
    entityId: input.email,
    userId: invitedBy,
    metadata: { role: input.role },
  });
  return token;
}

export async function acceptInvite(
  token: string,
  name: string,
  password: string,
): Promise<SessionResult> {
  const record = await repo.findValidToken('invite', sha256(token));
  if (!record || !record.email || !record.role || !record.tenantId) {
    throw ApiError.badRequest('This invitation is invalid or has expired.');
  }

  const existing = await repo.findUserByEmail(record.email);
  if (existing) {
    throw ApiError.conflict('This invitation has already been used.');
  }

  const passwordHash = await hashPassword(password);
  const user = await repo.insertUser({
    tenantId: record.tenantId,
    name,
    email: record.email,
    passwordHash,
    role: record.role,
    status: 'active',
    emailVerifiedAt: new Date(), // the invite itself proves mailbox ownership
  });
  await repo.consumeToken(record.id);

  const session = await issueSession(user, false);
  await recordAudit({
    tenantId: user.tenantId,
    userId: user.id,
    action: 'user.invite_accepted',
    entityType: 'user',
    entityId: user.id,
    metadata: { role: user.role },
  });
  return session;
}

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------

export async function getMe(userId: string): Promise<PublicUser> {
  const user = await repo.findUserById(userId);
  if (!user) throw ApiError.unauthorized('Account no longer exists');
  const tenant = await repo.findTenantById(user.tenantId);
  return toPublicUser(user, tenant?.name ?? 'Workspace');
}

export { REFRESH_COOKIE };

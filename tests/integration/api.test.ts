import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/**
 * Integration tests for the auth, RBAC and contact endpoints (FR-AUTH,
 * FR-WEB-08/09/10, tenant isolation). Requires DATABASE_URL; the suite is
 * skipped entirely when it is not configured so `npm test` always passes
 * on a fresh checkout.
 *
 * Runs against the real database - it creates and cleans up its own tenant.
 */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('API integration', () => {
  let app: Express;
  const stamp = Date.now();
  const adminEmail = `it-admin-${stamp}@taxvault.test`;
  const analystEmail = `it-analyst-${stamp}@taxvault.test`;
  const otherEmail = `it-other-${stamp}@taxvault.test`;
  const inviteEmail = `it-invite-${stamp}@taxvault.test`;
  const password = 'IntegrationPass123!';
  let adminToken = '';
  let analystToken = '';
  let otherToken = '';

  beforeAll(async () => {
    // Ensure schema exists before hitting the endpoints
    const { ensureSchema } = await import('../../src/db/ensure-schema.js');
    await ensureSchema();
    const { createApp } = await import('../../src/app.js');
    app = createApp();
  }, 30_000);

  afterAll(async () => {
    // Best-effort cleanup of the tenants created by this run
    const { getDb } = await import('../../src/db/client.js');
    const { tenants, users, refreshTokens, oneTimeTokens, auditLogs, contactMessages } =
      await import('../../src/db/schema.js');
    const { eq, inArray } = await import('drizzle-orm');
    const db = getDb();
    if (!db) return;

    const emails = [adminEmail, analystEmail, otherEmail, inviteEmail];
    const rows = await db
      .select({ tenantId: users.tenantId, id: users.id, email: users.email })
      .from(users)
      .where(inArray(users.email, emails));
    const userIds = rows.map((r) => r.id);
    const tenantIds = rows.map((r) => r.tenantId);

    if (userIds.length > 0) {
      await db.delete(refreshTokens).where(inArray(refreshTokens.userId, userIds));
      await db.delete(auditLogs).where(inArray(auditLogs.userId, userIds));
      await db.delete(oneTimeTokens).where(inArray(oneTimeTokens.userId, userIds));
      await db.delete(users).where(inArray(users.id, userIds));
    }
    await db.delete(oneTimeTokens).where(inArray(oneTimeTokens.email, emails));
    if (tenantIds.length > 0) {
      await db.delete(tenants).where(inArray(tenants.id, tenantIds));
    }
    await db.delete(contactMessages).where(eq(contactMessages.subject, 'Integration test message'));

    const { closeDatabase } = await import('../../src/db/client.js');
    await closeDatabase();
  }, 30_000);

  async function registerOrg(email: string): Promise<{ token: string; userId: string }> {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: `User ${email}`,
        email,
        organizationName: `Org ${stamp}-${email.split('@')[0]}`,
        password,
      })
      .expect(201);
    return { token: res.body.accessToken, userId: res.body.user.id };
  }

  it('GET /health returns status without auth (NFR-F-01)', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toHaveProperty('status');
    expect(res.body).toHaveProperty('version');
    expect(['up', 'down', 'unconfigured']).toContain(res.body.db);
  });

  it('register creates a tenant, Org Admin and returns a session (FR-AUTH-01)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Admin User',
        email: adminEmail,
        organizationName: `Admin Org ${stamp}`,
        password,
      })
      .expect(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.role).toBe('org_admin');
    expect(res.body.user.tenantName).toBe(`Admin Org ${stamp}`);
    adminToken = res.body.accessToken;
    // httpOnly refresh cookie is set
    const setCookie = String(res.headers['set-cookie'] ?? '').split(',').join(';');
    expect(setCookie).toContain('taxvault_refresh=');
    expect(setCookie.toLowerCase()).toContain('httponly');
  });

  it('rejects duplicate registration (409)', async () => {
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Admin User',
        email: adminEmail,
        organizationName: 'Dup Org',
        password,
      })
      .expect(409);
  });

  it('login works and returns the profile (FR-WEB-09)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.email).toBe(adminEmail);
    adminToken = res.body.accessToken;
  });

  it('login failure is generic and does not reveal the account', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `missing-${stamp}@taxvault.test`, password: 'WrongPass123!' })
      .expect(401);
    expect(res.body.error.message).toBe('Incorrect email or password.');

    const res2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'WrongPass123!' })
      .expect(401);
    expect(res2.body.error.message).toBe('Incorrect email or password.');
  });

  it('rejects malformed login bodies with validation details', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'nope' }).expect(400);
    expect(res.body.error.code).toBe('bad_request');
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  it('GET /auth/me requires a token', async () => {
    await request(app).get('/api/v1/auth/me').expect(401);
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.user.email).toBe(adminEmail);
  });

  it('rejects a tampered access token', async () => {
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken.slice(0, -4)}AAAA`)
      .expect(401);
  });

  it('admin can list users of their own tenant only (FR-ORG-02)', async () => {
    const res = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    for (const item of res.body.items) {
      expect(item.email).toContain('@taxvault.test');
    }
  });

  it('non-admin cannot list users (FR-AUTH-04)', async () => {
    // The analyst joins the ADMIN's tenant through a real invitation
    // (FR-WEB-11), so this is a genuinely non-admin user in an existing
    // tenant - registering a fresh org would make them an org_admin.
    const inviteRes = await request(app)
      .post('/api/v1/auth/invites')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: analystEmail, role: 'tax_analyst' })
      .expect(201);
    const token = new URL(inviteRes.body.inviteUrl).searchParams.get('token')!;
    const acceptRes = await request(app)
      .post('/api/v1/auth/accept-invite')
      .send({ token, name: 'IT Analyst', password })
      .expect(201);
    expect(acceptRes.body.user.role).toBe('tax_analyst');
    analystToken = acceptRes.body.accessToken;

    await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${analystToken}`)
      .expect(403);
  });

  it('admin invites a user and the invite can be accepted (FR-WEB-11)', async () => {
    const inviteRes = await request(app)
      .post('/api/v1/auth/invites')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: inviteEmail, role: 'tax_manager' })
      .expect(201);
    expect(inviteRes.body.inviteUrl).toContain('/accept-invite?token=');

    const token = new URL(inviteRes.body.inviteUrl).searchParams.get('token')!;
    const acceptRes = await request(app)
      .post('/api/v1/auth/accept-invite')
      .send({ token, name: 'IT Invitee', password })
      .expect(201);
    expect(acceptRes.body.user.email).toBe(inviteEmail);
    expect(acceptRes.body.user.role).toBe('tax_manager');
    expect(acceptRes.body.user.tenantId).toBe(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${adminToken}`).expect(200))
        .body.user.tenantId,
    );

    // Once the account exists, inviting the same address must conflict.
    const conflict = await request(app)
      .post('/api/v1/auth/invites')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: inviteEmail, role: 'tax_manager' })
      .expect(409);
    expect(conflict.body.error.code).toBe('conflict');
  });

  it('tenant isolation: another tenant never sees this tenant users', async () => {
    const { token } = await registerOrg(otherEmail);
    otherToken = token;
    const res = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    // Only members of otherEmail's own tenant
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].email).toBe(otherEmail);
    // And it must not include the admin of the first tenant
    expect(res.body.items.some((u: { email: string }) => u.email === adminEmail)).toBe(false);
  });

  it('audit log is admin-only and tenant-scoped (FR-LOG-03)', async () => {
    await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${analystToken}`)
      .expect(403);

    const res = await request(app)
      .get('/api/v1/audit-logs?limit=100')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    const actions = res.body.items.map((i: { action: string }) => i.action);
    expect(actions).toContain('auth.register');
    // All rows must belong to this tenant's users
    for (const item of res.body.items) {
      if (item.actor) expect(item.actor.email).toContain('@taxvault.test');
    }
  });

  it('dashboard summary works for signed-in users (FR-DASH-01)', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.counts.teamMembers).toBeGreaterThanOrEqual(1);
    expect(res.body.counts.auditEvents).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(res.body.recentActivity)).toBe(true);
  });

  it('contact form stores a valid message (FR-WEB-08)', async () => {
    const res = await request(app)
      .post('/api/v1/contact')
      .send({
        name: 'Integration Tester',
        email: `tester-${stamp}@example.com`,
        subject: 'Integration test message',
        message: 'This is a valid integration test message body.',
      })
      .expect(201);
    expect(res.body.message).toMatch(/thanks/i);
  });

  it('contact form rejects honeypot submissions', async () => {
    await request(app)
      .post('/api/v1/contact')
      .send({
        name: 'Spam Bot',
        email: `spam-${stamp}@example.com`,
        subject: 'Buy now',
        message: 'This is spam message body.',
        website: 'http://spam.example',
      })
      .expect(400);
  });

  it('refresh rotates the session and logout invalidates it (FR-AUTH-03)', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    const rawCookie = login.headers['set-cookie'];
    const cookie = (Array.isArray(rawCookie) ? rawCookie[0] : String(rawCookie ?? '')) as string;
    expect(cookie).toContain('taxvault_refresh=');

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .expect(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    // Old cookie was revoked -> second refresh with the original cookie fails
    await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('forgot-password always returns 202 (no account enumeration)', async () => {
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: `nobody-${stamp}@taxvault.test` })
      .expect(202);
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: adminEmail })
      .expect(202);
  });

  it('role change by admin is recorded in the audit log', async () => {
    // Invite a fresh user, accept it, then change their role
    const inviteRes = await request(app)
      .post('/api/v1/auth/invites')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: `rolechange-${stamp}@taxvault.test`, role: 'tax_manager' })
      .expect(201);
    const token = new URL(inviteRes.body.inviteUrl).searchParams.get('token')!;
    const acceptRes = await request(app)
      .post('/api/v1/auth/accept-invite')
      .send({ token, name: 'Role Change Target', password })
      .expect(201);
    const targetId = acceptRes.body.user.id;

    await request(app)
      .patch(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended' })
      .expect(200);

    const logs = await request(app)
      .get('/api/v1/audit-logs?action=user.updated&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(logs.body.items.length).toBeGreaterThanOrEqual(1);

    // Cleanup: delete the invited user directly
    const { getDb } = await import('../../src/db/client.js');
    const { users } = await import('../../src/db/schema.js');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    if (db) await db.delete(users).where(eq(users.id, targetId));
  });
});

import 'dotenv/config';

import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/**
 * Notice assistant + Ask + Gap integration smoke (FR-NOTICE-01..06,
 * FR-QA-01, FR-GAP-02). Registers a throwaway tenant, creates a case,
 * pastes a notice, runs extraction → confirm → checklist, checks the
 * response index and gap application. Requires DATABASE_URL.
 */
describe.skipIf(!process.env.DATABASE_URL)('Notice/Ask/Gap integration (smoke)', () => {
  let app: Express;
  let token = '';
  let caseId = '';
  let noticeId = '';

  const stamp = Date.now();
  const email = `it-notice-${stamp}@taxvault.test`;

  beforeAll(async () => {
    const { ensureSchema } = await import('../../src/db/ensure-schema.js');
    await ensureSchema();
    const { createApp } = await import('../../src/app.js');
    app = createApp();

    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Notice Tester',
        email,
        organizationName: `Notice Org ${stamp}`,
        password: 'IntegrationPass123!',
      });
    expect(reg.status).toBe(201);
    token = reg.body.accessToken as string;

    const created = await request(app)
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'VAT audit 2024',
        taxType: 'vat',
        taxYears: [2024],
        authority: 'NBR',
      })
      .expect(201);
    caseId = created.body.case.id as string;
  }, 60_000);

  afterAll(async () => {
    const { closeDatabase } = await import('../../src/db/client.js');
    await closeDatabase();
  }, 30_000);

  it('creates a notice from pasted text (FR-NOTICE-01)', async () => {
    const res = await request(app)
      .post('/api/v1/notices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        caseId,
        title: 'NBR VAT notice',
        noticeText:
          'Regarding your VAT position for Q3 2024: please provide copies of the input VAT invoices and the sales register. Respond no later than 31 January 2025.',
      })
      .expect(201);
    noticeId = res.body.notice.id as string;
    expect(res.body.notice.status).toBe('pending');
  });

  it('extracts suggested items for human review (FR-NOTICE-02)', async () => {
    const res = await request(app)
      .post(`/api/v1/notices/${noticeId}/extract`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    expect(res.body.items.every((i: { confirmed: boolean }) => i.confirmed === false)).toBe(true);
    expect(res.body.items.map((i: { type: string }) => i.type)).toContain('document_request');
  });

  it('confirms items and builds a checklist (FR-NOTICE-02/03)', async () => {
    const detail = await request(app)
      .get(`/api/v1/notices/${noticeId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const confirm = await request(app)
      .patch(`/api/v1/notices/${noticeId}/items`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        items: detail.body.items.map((i: { type: string; text: string }) => ({ type: i.type, text: i.text })),
      })
      .expect(200);
    expect(confirm.body.items.every((i: { confirmed: boolean }) => i.confirmed === true)).toBe(true);

    const built = await request(app)
      .post(`/api/v1/notices/${noticeId}/checklist/build`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(built.body.checklist.length).toBeGreaterThanOrEqual(1);
    // Fresh tenant has no documents: everything must be missing, never invented present.
    expect(built.body.missingCount).toBe(built.body.checklist.length);
  });

  it('returns a response index and cover draft (FR-NOTICE-05/06)', async () => {
    const index = await request(app)
      .get(`/api/v1/notices/${noticeId}/response-index`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(index.body.noticeId).toBe(noticeId);
    expect(index.body.missingCount).toBeGreaterThanOrEqual(1);

    const cover = await request(app)
      .post(`/api/v1/notices/${noticeId}/cover-summary`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cover.body.summary).toMatch(/Still to provide/);
    expect(cover.body.disclaimer).toBeTruthy();
  });

  it('answers questions with an honest insufficiency refusal when no evidence exists (FR-QA-03)', async () => {
    const res = await request(app)
      .post('/api/v1/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ q: 'What was the VAT charged on invoice INV-9999?', caseId })
      .expect(200);
    expect(res.body.insufficient).toBe(true);
    expect(res.body.disclaimer).toMatch(/not provide legal or tax advice/i);
  });

  it('applies the built-in VAT gap template (FR-GAP-02)', async () => {
    const res = await request(app)
      .post('/api/v1/gap-analysis/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ caseId, year: 2024 })
      .expect(200);
    expect(res.body.template.taxType).toBe('vat');
    expect(res.body.items.length).toBeGreaterThanOrEqual(4);
    expect(res.body.completenessScore).toBe(0); // no documents in this fresh tenant
  });

  it('rejects unauthenticated notice access', async () => {
    await request(app).get('/api/v1/notices').expect(401);
    await request(app).post('/api/v1/ask').send({ q: 'x' }).expect(401);
  });
});

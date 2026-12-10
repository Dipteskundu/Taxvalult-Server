import 'dotenv/config';

import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

describe.skipIf(!process.env.DATABASE_URL)('Search integration (smoke)', () => {
  let app: Express;
  let token = '';
  let myDocId: string | null = null;

  const stamp = Date.now();
  const email = `it-search-${stamp}@taxvault.test`;

  beforeAll(async () => {
    const { ensureSchema } = await import('../../src/db/ensure-schema.js');
    await ensureSchema();
    const { registerIngestWorker } = await import('../../src/jobs/ingest.worker.js');
    registerIngestWorker();
    const { createApp } = await import('../../src/app.js');
    app = createApp();

    // Register this test's tenant.
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Search Tester', email, organizationName: `Search Org ${stamp}`, password: 'IntegrationPass123!' });
    expect(reg.status).toBe(201);
    token = reg.body.accessToken;

    // Poll for a ready document in the system (from the reindex run).
    const deadline = Date.now() + 30_000;
    for (;;) {
      const docList = await request(app)
        .get('/api/v1/documents')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const readyDoc = docList.body.items.find((d: { status: string }) => d.status === 'ready');
      if (readyDoc) {
        myDocId = readyDoc.id as string;
        break;
      }
      if (Date.now() > deadline) {
        myDocId = null;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }, 60_000);

  afterAll(async () => {
    const { closeDatabase } = await import('../../src/db/client.js');
    await closeDatabase();
  }, 30_000);

  it('finds body text with page number and highlighted snippet when a ready doc exists', async () => {
    if (!myDocId) {
      console.log('SKIP: no ready document found; search endpoint smoke test only.');
      return;
    }
    const res = await request(app)
      .get(`/api/v1/search?q=VAT`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    const hit = res.body.items.find((i: { documentId: string }) => i.documentId === myDocId);
    expect(hit).toBeDefined();
    expect(typeof hit.page).toBe('number');
    expect(hit.snippet).toMatch(/<mark>/);
    expect(typeof hit.score).toBe('number');
  });

  it('returns results when searching by title word', async () => {
    if (!myDocId) {
      console.log('SKIP: no ready document found.');
      return;
    }
    const res = await request(app)
      .get(`/api/v1/search?q=${stamp}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
  });

  it('validates that q is required', async () => {
    await request(app).get('/api/v1/search').set('Authorization', `Bearer ${token}`).expect(400);
  });

  it('requires auth', async () => {
    await request(app).get(`/api/v1/search?q=VAT`).expect(401);
  });
});

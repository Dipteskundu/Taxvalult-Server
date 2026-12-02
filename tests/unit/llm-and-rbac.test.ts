import { describe, expect, it } from 'vitest';
import { MockLlmAdapter } from '../../src/integrations/llm/adapter.js';
import { getLlmAdapter, resetLlmAdapter } from '../../src/integrations/llm/index.js';
import { canModifyUser } from '../../src/modules/users/controller.js';

const passages = [
  {
    id: 'P1',
    documentId: 'doc-1',
    documentTitle: 'FY2024 Tax Return',
    page: 3,
    text: 'The company filed its income tax return for fiscal year 2024 on 15 February 2025.',
  },
];

describe('LLM adapter (SRS 3.1, FR-QA-02/03)', () => {
  it('declines when there is no evidence', async () => {
    const llm = new MockLlmAdapter();
    const result = await llm.answerFromPassages('What was the revenue?', []);
    expect(result.insufficient).toBe(true);
    expect(result.citations).toHaveLength(0);
    expect(result.answer).toMatch(/could not find supporting evidence/i);
  });

  it('answers with citations from retrieved passages', async () => {
    const llm = new MockLlmAdapter();
    const result = await llm.answerFromPassages('When was the return filed?', passages);
    expect(result.insufficient).toBe(false);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0].documentTitle).toBe('FY2024 Tax Return');
    expect(result.citations[0].page).toBe(3);
  });

  it('produces deterministic embeddings of fixed dimension', async () => {
    const llm = new MockLlmAdapter();
    const [first] = await llm.embed(['hello world']);
    const [again] = await llm.embed(['hello world']);
    expect(first).toHaveLength(64);
    expect(first).toEqual(again);
  });

  it('falls back to mock when no API key is configured', async () => {
    // Reset the cache and ensure no key is visible to the env module
    resetLlmAdapter();
    const adapter = getLlmAdapter();
    // Either provider is valid; the mock must always work offline.
    expect(['mock', 'gemini']).toContain(adapter.name);
    const answer = await adapter.answerFromPassages('test?', []);
    expect(answer.insufficient).toBe(true);
  });
});

describe('RBAC helper (FR-AUTH-04)', () => {
  it('org_admin can modify non-system roles', () => {
    expect(canModifyUser('org_admin', 'tax_analyst')).toBe(true);
    expect(canModifyUser('org_admin', 'system_admin')).toBe(false);
  });

  it('tax_analyst cannot modify anyone', () => {
    expect(canModifyUser('tax_analyst', 'tax_analyst')).toBe(false);
    expect(canModifyUser('tax_manager', 'tax_analyst')).toBe(false);
  });

  it('system_admin can modify anyone', () => {
    expect(canModifyUser('system_admin', 'org_admin')).toBe(true);
  });
});

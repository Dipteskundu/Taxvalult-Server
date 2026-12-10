import { recordAudit } from '../../utils/audit.js';
import type { AuthUser } from '../../middleware/auth.js';
import { getLlmAdapter } from '../../integrations/llm/index.js';
import type { RetrievedPassage } from '../../integrations/llm/adapter.js';
import * as searchRepo from '../search/repository.js';
import * as repo from './repository.js';
import { ASK_DISCLAIMER, type AskRequest } from './schema.js';

/**
 * Q&A service (FR-QA-01..08): retrieve passages with the vault search, then
 * answer strictly from them via the LLM adapter. When evidence is missing
 * the adapter refuses (insufficient=true) instead of guessing (FR-QA-03).
 * Every question is written to the audit trail (FR-LOG-01).
 */
export async function answer(actor: AuthUser, input: AskRequest, ip: string | null) {
  const { items } = await searchRepo.search(actor.tenantId, {
    q: input.q,
    caseId: input.caseId,
    year: input.year,
    taxType: input.taxType,
    docType: input.docType,
    limit: 8,
    offset: 0,
  });

  const chunkIds = items.flatMap((h) => (h.chunkId ? [h.chunkId] : []));
  const chunkTexts = await repo.getChunkTexts(actor.tenantId, chunkIds);

  const passages: RetrievedPassage[] = items.map((hit, idx) => {
    const chunk = hit.chunkId ? chunkTexts.get(hit.chunkId) : undefined;
    return {
      id: `P${idx + 1}`,
      documentId: hit.documentId,
      documentTitle: hit.title,
      page: chunk?.page ?? hit.page ?? 1,
      text: chunk?.text ?? stripMarks(hit.snippet),
    };
  });

  const result = await getLlmAdapter().answerFromPassages(input.q, passages);

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: 'qa.asked',
    entityType: 'question',
    ip,
    metadata: {
      q: input.q,
      caseId: input.caseId ?? null,
      year: input.year ?? null,
      retrieved: passages.length,
      citations: result.citations.length,
      insufficient: result.insufficient,
    },
  });

  return {
    question: input.q,
    answer: result.answer,
    citations: result.citations,
    insufficient: result.insufficient,
    disclaimer: ASK_DISCLAIMER,
  };
}

function stripMarks(snippet: string): string {
  return snippet.replace(/<\/?mark>/g, '').trim();
}

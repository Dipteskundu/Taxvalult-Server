import { and, eq, inArray } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import { chunks, documents } from '../../db/schema.js';

/**
 * Ask repository: fetch the full chunk texts behind search hits so the LLM
 * answers from real passages (with document + page for citations), not from
 * search snippets (FR-QA-02).
 */
export async function getChunkTexts(tenantId: string, chunkIds: string[]) {
  if (chunkIds.length === 0) return new Map<string, { text: string; page: number }>();
  const db = requireDb();
  const rows = await db
    .select({ id: chunks.id, text: chunks.text, page: chunks.page })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(
        eq(chunks.tenantId, tenantId),
        eq(documents.tenantId, tenantId),
        inArray(chunks.id, chunkIds),
      ),
    );
  return new Map(rows.map((r) => [r.id, { text: r.text, page: r.page }]));
}

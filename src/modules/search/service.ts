import { recordAudit } from '../../utils/audit.js';
import * as repo from './repository.js';
import type { SearchQuery } from './schema.js';

export interface SearchResponse {
  query: string;
  items: repo.SearchHit[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Run a keyword search (FR-SEARCH-01..05) and record it on the audit trail
 * (FR-LOG-01) — what was searched, with which filters, matters later.
 */
export async function search(
  tenantId: string,
  userId: string,
  query: SearchQuery,
): Promise<SearchResponse> {
  const { items, total } = await repo.search(tenantId, query);

  await recordAudit({
    tenantId,
    userId,
    action: 'search.query',
    entityType: 'search',
    metadata: {
      q: query.q,
      results: total,
      filters: {
        year: query.year,
        taxType: query.taxType,
        docType: query.docType,
        caseId: query.caseId,
        tag: query.tag,
        uploader: query.uploader,
        from: query.from,
        to: query.to,
      },
    },
  });

  return { query: query.q, items, total, limit: query.limit, offset: query.offset };
}

import { sql } from 'drizzle-orm';
import { requireDb } from '../../db/client.js';
import type { SearchQuery } from './schema.js';

export interface SearchHit {
  chunkId: string | null;
  documentId: string;
  /** Source page for content hits; null for metadata-only hits (FR-SEARCH-04). */
  page: number | null;
  /** HTML snippet from ts_headline; only `<mark>` tags are markup (see service). */
  snippet: string;
  title: string;
  originalName: string;
  docType: string | null;
  taxType: string | null;
  taxYear: number | null;
  uploadedAt: Date;
  uploaderName: string | null;
  score: number;
}

export interface SearchRows {
  items: SearchHit[];
  total: number;
}

/**
 * ts_headline options: at most two fragments around the match, highlighted
 * with `<mark>` so the client can escape everything else and re-enable only
 * the highlight tags (snippet text is user content — never trusted raw).
 */
const CHUNK_HEADLINE =
  'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=18, MinWords=6, FragmentDelimiter= … ';
const TITLE_HEADLINE =
  'StartSel=<mark>, StopSel=</mark>, MaxFragments=1, MaxWords=12, MinWords=4, FragmentDelimiter= … ';

interface Row {
  chunk_id: string | null;
  document_id: string;
  page: number | null;
  snippet: string | null;
  title: string;
  original_name: string;
  doc_type: string | null;
  tax_type: string | null;
  tax_year: number | null;
  uploaded_at: Date;
  uploader_name: string | null;
  score: string | number;
  total: string | number;
}

/**
 * Keyword search over the tenant's evidence (FR-SEARCH-01/02/05).
 *
 * Two hit sources are merged: chunk rows (extracted text, with page numbers
 * and snippets) and metadata-only rows for documents whose title matches but
 * which have no matching chunk (upload pending, extraction failed, or the
 * match is purely in the title). A document is suppressed from the metadata
 * source when any of its chunks already matched, so it appears either once
 * per matching page or exactly once as a title hit — never both.
 *
 * Everything is parameterised; tenant isolation and the soft-delete filter
 * apply to both sources.
 */
export async function search(tenantId: string, query: SearchQuery): Promise<SearchRows> {
  const db = requireDb();

  // Document-level filters shared by both sources (FR-SEARCH-02).
  const docFilters = [sql`d.tenant_id = ${tenantId}`, sql`d.deleted_at IS NULL`];
  if (query.year) docFilters.push(sql`d.tax_year = ${query.year}`);
  if (query.taxType) docFilters.push(sql`d.tax_type = ${query.taxType}`);
  if (query.docType) docFilters.push(sql`d.doc_type = ${query.docType}`);
  if (query.caseId) {
    docFilters.push(sql`EXISTS (
      SELECT 1 FROM case_documents cd
      WHERE cd.document_id = d.id AND cd.case_id = ${query.caseId}
    )`);
  }
  if (query.tag) docFilters.push(sql`${query.tag} = ANY(d.tags)`);
  if (query.uploader) docFilters.push(sql`d.uploaded_by = ${query.uploader}`);
  if (query.from) docFilters.push(sql`d.created_at >= ${query.from}`);
  if (query.to) docFilters.push(sql`d.created_at <= ${query.to}`);
  const docWhere = sql.join(docFilters, sql` AND `);

  const result = await db.execute(sql`
    WITH terms AS (
      SELECT websearch_to_tsquery('english', ${query.q}) AS q
    ),
    chunk_hits AS (
      SELECT
        c.id AS chunk_id,
        d.id AS document_id,
        c.page AS page,
        ts_headline('english', c.text, terms.q, ${CHUNK_HEADLINE}) AS snippet,
        d.title AS title,
        d.original_name AS original_name,
        d.doc_type AS doc_type,
        d.tax_type AS tax_type,
        d.tax_year AS tax_year,
        d.created_at AS uploaded_at,
        u.name AS uploader_name,
        ts_rank(c.search_vector, terms.q) AS score
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      LEFT JOIN users u ON u.id = d.uploaded_by
      CROSS JOIN terms
      WHERE ${docWhere} AND c.search_vector @@ terms.q
    ),
    doc_hits AS (
      SELECT
        NULL::uuid AS chunk_id,
        d.id AS document_id,
        NULL::integer AS page,
        ts_headline('english', d.title || ' ' || coalesce(d.original_name, ''), terms.q, ${TITLE_HEADLINE}) AS snippet,
        d.title AS title,
        d.original_name AS original_name,
        d.doc_type AS doc_type,
        d.tax_type AS tax_type,
        d.tax_year AS tax_year,
        d.created_at AS uploaded_at,
        u.name AS uploader_name,
        ts_rank(d.search_vector, terms.q) * 0.7 AS score
      FROM documents d
      LEFT JOIN users u ON u.id = d.uploaded_by
      CROSS JOIN terms
      WHERE ${docWhere}
        AND d.search_vector @@ terms.q
        AND NOT EXISTS (
          SELECT 1 FROM chunks c
          WHERE c.document_id = d.id AND c.search_vector @@ terms.q
        )
    ),
    hits AS (
      SELECT * FROM chunk_hits
      UNION ALL
      SELECT * FROM doc_hits
    )
    SELECT hits.*, count(*) OVER() AS total
    FROM hits
    ORDER BY score DESC, uploaded_at DESC
    LIMIT ${query.limit} OFFSET ${query.offset}
  `);

  const rows = result.rows as unknown as Row[];
  const total = rows.length > 0 ? Number(rows[0].total) : 0;
  return {
    total,
    items: rows.map((row) => ({
      chunkId: row.chunk_id,
      documentId: row.document_id,
      page: row.page,
      snippet: row.snippet ?? '',
      title: row.title,
      originalName: row.original_name,
      docType: row.doc_type,
      taxType: row.tax_type,
      taxYear: row.tax_year,
      uploadedAt: row.uploaded_at,
      uploaderName: row.uploader_name,
      score: Number(row.score),
    })),
  };
}

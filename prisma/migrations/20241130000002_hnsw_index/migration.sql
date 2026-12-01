-- HNSW index for vector similarity search on document_chunks
-- This migration should be run AFTER initial data is loaded
-- Run with: CREATE INDEX CONCURRENTLY for production to avoid locks

-- Create HNSW index on embedding column for fast vector search
-- m = 16 (connections per layer), ef_construction = 64 (build time accuracy)
CREATE INDEX CONCURRENTLY IF NOT EXISTS "document_chunks_embedding_hnsw_idx"
ON "document_chunks" USING hnsw ("embedding" vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- GIN index for full-text search on document content
CREATE INDEX CONCURRENTLY IF NOT EXISTS "document_chunks_content_gin_idx"
ON "document_chunks" USING gin (to_tsvector('english', "content"));

-- Composite index for tenant-scoped vector search
CREATE INDEX CONCURRENTLY IF NOT EXISTS "document_chunks_tenant_embedding_idx"
ON "document_chunks" ("tenantId", "embedding")
WHERE "embedding" IS NOT NULL;

-- Composite index for tenant + document lookup
CREATE INDEX CONCURRENTLY IF NOT EXISTS "document_chunks_tenant_document_idx"
ON "document_chunks" ("tenantId", "documentId");
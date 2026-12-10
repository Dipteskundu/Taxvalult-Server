import { getDb } from '../db/client.js';
import { chunks as chunksTable, documents } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { logger } from '../config/logger.js';
import { extractText } from '../integrations/extract/index.js';
import { decryptBuffer, getStorageAdapter } from '../integrations/storage/index.js';
import { chunkPages } from './chunking.js';
import { getJobQueue } from './queue.js';

/**
 * Ingestion worker (SRS 3.2): extract text, chunk it for search, record the
 * outcome against the document status, and let the client poll
 * `GET /documents/:id`.
 *
 * Step 2 (malware scan) belongs to the storage adapter and step 5
 * (embeddings) to the semantic-search slice; this worker owns steps 3, 4
 * and the status transitions in step 6.
 */

export function registerIngestWorker(): void {
  getJobQueue().register('document.ingest', async ({ documentId }) => {
    await ingestDocument(documentId);
  });
}

export async function ingestDocument(documentId: string): Promise<void> {
  const db = getDb();
  if (!db) {
    logger.warn({ documentId }, 'ingest skipped: database not configured');
    return;
  }

  const [doc] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  if (!doc) {
    logger.warn({ documentId }, 'ingest skipped: document no longer exists');
    return;
  }

  await setStatus(documentId, 'processing', null);

  try {
    // Read back the encrypted object, decrypt, then extract (SRS 3.2 step 3).
    const blob = await getStorageAdapter().get(doc.storageKey);
    const plaintext = decryptBuffer(blob);

    const result = await extractText(plaintext, doc.mimeType);
    if (result.ok) {
      // Step 4: split the extracted text into page-numbered search chunks.
      const pages =
        result.pages && result.pages.length > 0 ? result.pages : [{ page: 1, text: result.text }];
      const textChunks = chunkPages(pages);
      await db.delete(chunksTable).where(eq(chunksTable.documentId, documentId));
      if (textChunks.length > 0) {
        await db.insert(chunksTable).values(
          textChunks.map((chunk) => ({
            tenantId: doc.tenantId,
            documentId,
            page: chunk.page,
            chunkIndex: chunk.index,
            text: chunk.text,
          })),
        );
      }

      await db
        .update(documents)
        .set({
          status: 'ready',
          statusReason: null,
          extractedText: result.text,
          extractedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId));
      logger.info(
        {
          documentId,
          method: result.method,
          chars: result.text.length,
          chunks: textChunks.length,
        },
        'document ready',
      );
      return;
    }

    await db
      .update(documents)
      .set({
        status: 'failed',
        statusReason: result.message,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
    logger.warn({ documentId, reason: result.reason }, 'document processing failed');
  } catch (err) {
    logger.error({ err, documentId }, 'document ingestion crashed');
    await setStatus(documentId, 'failed', 'Processing failed unexpectedly. Retry the extraction.');
  }
}

async function setStatus(
  documentId: string,
  status: 'processing' | 'failed',
  reason: string | null,
): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db
    .update(documents)
    .set({ status, statusReason: reason, updatedAt: new Date() })
    .where(eq(documents.id, documentId));
}

/**
 * Recover documents stuck in `processing` after a restart (at-most-once
 * queue). Called once at boot so the UI never shows a spinner forever.
 */
export async function recoverStaleJobs(): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  const updated = await db
    .update(documents)
    .set({
      status: 'failed',
      statusReason: 'Processing was interrupted by a restart. Retry the extraction.',
      updatedAt: new Date(),
    })
    .where(eq(documents.status, 'processing'))
    .returning({ id: documents.id });
  if (updated.length > 0) {
    logger.warn({ count: updated.length }, 'reset documents stuck in processing');
  }
  return updated.length;
}

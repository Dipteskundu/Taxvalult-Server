import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { closeDatabase, getDb } from '../src/db/client.js';
import { documents } from '../src/db/schema.js';
import { ingestDocument } from '../src/jobs/ingest.worker.js';

/**
 * Rebuilds search chunks for documents that were ingested before chunking
 * existed (or after a chunking change): re-reads each stored file, re-runs
 * extraction and rewrites its page-numbered chunks.
 *
 * Usage: npm run search:reindex
 */
async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(eq(documents.status, 'ready'));

  console.log(`Reindexing ${rows.length} ready document(s)...`);
  for (const row of rows) {
    await ingestDocument(row.id);
    console.log(`  done: ${row.title}`);
  }
  console.log('Search index is up to date.');
  await closeDatabase();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

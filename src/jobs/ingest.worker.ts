import { getQueue, type IngestDocumentJob } from './queue.js';
import { logger } from '../config/logger.js';
import { prisma } from '../app.js';

type DocumentStatus = 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';

export async function startWorker(): Promise<void> {
  const queue = await getQueue();

  await queue.work(
    'ingest-document',
    async (jobs: Array<{ data: IngestDocumentJob; id: string | number }>) => {
      for (const job of jobs) {
        const { documentId, tenantId, storageKey, mimeType } = job.data;
        const requestId = `ingest-${documentId}`;

        const log = logger.child({ requestId, documentId, tenantId });

        log.info('Starting document ingestion', { mimeType, storageKey });

        try {
          await processDocument(documentId, tenantId, storageKey, mimeType, log);
          log.info('Document ingestion completed successfully');
        } catch (error) {
          log.error('Document ingestion failed', { error });
          await updateDocumentStatus(documentId, 'FAILED', error instanceof Error ? error.message : 'Unknown error');
          throw error;
        }
      }
    }
  );

  await queue.work('send-email', async (jobs: Array<{ data: { to: string }; id: string | number }>) => {
    for (const job of jobs) {
      const log = logger.child({ requestId: `email-${job.id}` });
      log.info('Sending email (stub)', { to: job.data.to });
    }
  });

  await queue.work('backup-db', async (jobs: Array<{ id: string | number }>) => {
    for (const job of jobs) {
      const log = logger.child({ requestId: `backup-${job.id}` });
      log.info('Running database backup (stub)');
    }
  });

  logger.info('All workers registered');
}

async function processDocument(
  documentId: string,
  tenantId: string,
  storageKey: string,
  mimeType: string,
  log: ReturnType<typeof logger.child>
): Promise<void> {
  await updateDocumentStatus(documentId, 'PROCESSING');

  const text = await extractText(storageKey, mimeType, log);
  const chunks = chunkText(text, 800, 120);

  const embeddings = await generateEmbeddings(chunks.map(c => c.text), log);

  await storeChunks(documentId, tenantId, chunks, embeddings, log);

  await updateDocumentStatus(documentId, 'READY', undefined, 0.95);
}

async function extractText(storageKey: string, mimeType: string, log: ReturnType<typeof logger.child>): Promise<string> {
  log.debug('Extracting text (stub implementation)', { storageKey, mimeType });
  return `Sample extracted text from ${storageKey}. This is a placeholder for the actual text extraction logic that would use pdf-parse, mammoth, xlsx, or Tesseract.js depending on the file type.`;
}

function chunkText(text: string, chunkSize: number, overlap: number): Array<{ text: string; pageNumber?: number; chunkIndex: number }> {
  const chunks: Array<{ text: string; pageNumber?: number; chunkIndex: number }> = [];
  const words = text.split(/\s+/);
  let index = 0;

  for (let i = 0; i < words.length; i += chunkSize - overlap) {
    const chunkWords = words.slice(i, i + chunkSize);
    if (chunkWords.length === 0) break;
    chunks.push({
      text: chunkWords.join(' '),
      pageNumber: Math.floor(i / chunkSize) + 1,
      chunkIndex: index++,
    });
  }

  return chunks;
}

async function generateEmbeddings(texts: string[], log: ReturnType<typeof logger.child>): Promise<number[][]> {
  log.debug('Generating embeddings (stub implementation)', { count: texts.length });
  return texts.map(() => new Array(768).fill(0).map(() => Math.random() * 2 - 1));
}

async function storeChunks(
  documentId: string,
  tenantId: string,
  chunks: Array<{ text: string; pageNumber?: number; chunkIndex: number }>,
  embeddings: number[][],
  log: ReturnType<typeof logger.child>
): Promise<void> {
  log.debug('Storing chunks (stub implementation)', { count: chunks.length });
  for (let i = 0; i < chunks.length; i++) {
    await prisma.$executeRaw`
      INSERT INTO "document_chunks" ("id", "documentId", "tenantId", "content", "embedding", "pageNumber", "chunkIndex")
      VALUES (gen_random_uuid(), ${documentId}::uuid, ${tenantId}::uuid, ${chunks[i].text}, ${`[${embeddings[i].join(',')}]`}::vector, ${chunks[i].pageNumber}, ${chunks[i].chunkIndex})
      ON CONFLICT DO NOTHING
    `;
  }
}

async function updateDocumentStatus(
  documentId: string,
  status: DocumentStatus,
  errorReason?: string,
  ocrConfidence?: number
): Promise<void> {
  await prisma.document.update({
    where: { id: documentId },
    data: {
      status,
      errorReason,
      ocrConfidence,
    },
  });
}
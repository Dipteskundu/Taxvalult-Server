import * as pgBossModule from 'pg-boss';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

const PgBoss = pgBossModule.PgBoss;

const env = getEnv();

let pgBossInstance: InstanceType<typeof PgBoss> | null = null;

export async function getQueue(): Promise<InstanceType<typeof PgBoss>> {
  if (pgBossInstance) return pgBossInstance;

  pgBossInstance = new PgBoss({
    connectionString: env.DATABASE_URL,
    schema: 'pgboss',
    maintenanceIntervalSeconds: 3600,
    monitorIntervalSeconds: 60,
  });

  await pgBossInstance.start();
  logger.info('pg-boss queue started');

  // Create queues with proper options
  await pgBossInstance.createQueue('ingest-document', {
    expireInSeconds: 900,
    retentionSeconds: 86400,
    retryLimit: 3,
    retryDelay: 60,
    retryBackoff: true,
  });

  await pgBossInstance.createQueue('send-email', {
    expireInSeconds: 900,
    retentionSeconds: 86400,
    retryLimit: 3,
    retryDelay: 300,
    retryBackoff: true,
  });

  await pgBossInstance.createQueue('backup-db', {
    expireInSeconds: 3600,
    retentionSeconds: 86400,
    retryLimit: 1,
    retryDelay: 3600,
  });

  return pgBossInstance;
}

export async function stopQueue(): Promise<void> {
  if (pgBossInstance) {
    await pgBossInstance.stop();
    pgBossInstance = null;
    logger.info('pg-boss queue stopped');
  }
}

export interface IngestDocumentJob {
  documentId: string;
  tenantId: string;
  storageKey: string;
  mimeType: string;
}

export interface SendEmailJob {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface BackupDbJob {
  triggeredBy: 'schedule' | 'manual';
}

export const JOB_NAMES = {
  INGEST_DOCUMENT: 'ingest-document',
  SEND_EMAIL: 'send-email',
  BACKUP_DB: 'backup-db',
} as const;

export async function queueIngestDocument(job: IngestDocumentJob): Promise<string> {
  const queue = await getQueue();
  const jobId = await queue.send(JOB_NAMES.INGEST_DOCUMENT, job, {
    singletonKey: `ingest-${job.documentId}`,
  });
  if (!jobId) throw new Error('Failed to queue ingest document job');
  return jobId;
}

export async function queueSendEmail(job: SendEmailJob): Promise<string> {
  const queue = await getQueue();
  const jobId = await queue.send(JOB_NAMES.SEND_EMAIL, job);
  if (!jobId) throw new Error('Failed to queue send email job');
  return jobId;
}

export async function queueBackupDb(job: BackupDbJob): Promise<string> {
  const queue = await getQueue();
  const jobId = await queue.send(JOB_NAMES.BACKUP_DB, job);
  if (!jobId) throw new Error('Failed to queue backup db job');
  return jobId;
}
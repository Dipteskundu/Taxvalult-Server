/**
 * Minimal in-process job queue (SRS DEP-12: the worker runs inside the API
 * process for the MVP).
 *
 * Deliberately behind a tiny interface so a PostgreSQL-backed queue
 * (pg-boss, SRS 3.1) can replace it later without touching callers. Jobs are
 * at-most-once in this implementation: a crash mid-job leaves the document in
 * `processing`, which `recoverStaleJobs()` resets on the next boot.
 */
import { logger } from '../config/logger.js';

export type JobName = 'document.ingest';

export interface JobPayload {
  documentId: string;
}

type Handler = (payload: JobPayload) => Promise<void>;

export interface JobQueue {
  enqueue(name: JobName, payload: JobPayload): void;
  /** Register the handler for a job name. */
  register(name: JobName, handler: Handler): void;
  /** Wait for all in-flight jobs to settle (used by tests and shutdown). */
  drain(): Promise<void>;
}

class InProcessQueue implements JobQueue {
  private readonly handlers = new Map<JobName, Handler>();
  private readonly inFlight = new Set<Promise<void>>();

  register(name: JobName, handler: Handler): void {
    this.handlers.set(name, handler);
  }

  enqueue(name: JobName, payload: JobPayload): void {
    const handler = this.handlers.get(name);
    if (!handler) {
      logger.warn({ name }, 'no handler registered for job; dropping');
      return;
    }
    const run = (async () => {
      try {
        await handler(payload);
      } catch (err) {
        // The worker records failure against the document; this is the backstop.
        logger.error({ err, name, payload }, 'job failed');
      }
    })();
    this.inFlight.add(run);
    void run.finally(() => this.inFlight.delete(run));
  }

  async drain(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }
}

let queue: JobQueue = new InProcessQueue();

export function getJobQueue(): JobQueue {
  return queue;
}

/** Test hook: replace the queue (or install a spy). */
export function setJobQueue(next: JobQueue): void {
  queue = next;
}

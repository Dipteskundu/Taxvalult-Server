import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { StorageNotFoundError, type StorageAdapter, type PutOptions } from './types.js';

/**
 * Local filesystem storage adapter — the default `STORAGE_DRIVER=local`.
 *
 * Objects live under `STORAGE_DIR` in the SRS key layout
 * (`tenantId/caseId/documentId`). Files are written as opaque ciphertext by
 * the caller; the driver never sees plaintext. Swap to the S3/B2 adapter by
 * setting `STORAGE_DRIVER=s3` once credentials exist (SRS 3.4.2).
 */
export class LocalStorageAdapter implements StorageAdapter {
  readonly name = 'local' as const;
  private readonly root: string;

  constructor(root: string = env.STORAGE_DIR) {
    this.root = path.resolve(root);
  }

  /** Reject keys that would escape the storage root (defence in depth). */
  private resolve(key: string): string {
    if (!key || key.includes('..') || path.isAbsolute(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const target = path.resolve(this.root, key);
    const rel = path.relative(this.root, target);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Storage key escapes root: ${key}`);
    }
    return target;
  }

  async put(key: string, data: Buffer, _options?: PutOptions): Promise<void> {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async get(key: string): Promise<Buffer> {
    const target = this.resolve(key);
    try {
      return await readFile(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new StorageNotFoundError(key);
      }
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  async resolveUrl(key: string): Promise<string> {
    // Local files are streamed by the API over a signed URL, not read here.
    return this.resolve(key);
  }
}

import { env } from '../../config/env.js';
import { LocalStorageAdapter } from './local-adapter.js';
import type { StorageAdapter } from './types.js';

/**
 * Storage factory (SRS 3.4.2 "Portability"): pick the driver from
 * configuration, never from code. The S3/Backblaze B2 adapter implements the
 * same interface and slots in here when credentials exist.
 */
let cached: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (cached) return cached;

  switch (env.STORAGE_DRIVER) {
    case 's3':
      // Not implemented yet: no B2 account/credentials (see .env.example).
      // Fail loudly rather than silently writing plaintext to disk.
      throw new Error(
        'STORAGE_DRIVER=s3 is not available yet. Set STORAGE_DRIVER=local or add the B2 adapter.',
      );
    case 'local':
    default:
      cached = new LocalStorageAdapter();
      break;
  }
  return cached;
}

/** Test hook: clear the memoised adapter. */
export function resetStorageAdapter(): void {
  cached = null;
}

export * from './types.js';
export { encryptBuffer, decryptBuffer, hashFile, resetEncryptionKey } from './encryption.js';

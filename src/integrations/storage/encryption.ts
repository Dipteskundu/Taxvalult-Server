import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Application-level file encryption (SRS 3.4.2, NFR-S-01).
 *
 * AES-256-GCM, one key for the whole deployment, held in the environment.
 * The layout of an encrypted blob is:
 *
 *   [12-byte IV][16-byte auth tag][ciphertext]
 *
 * Files are encrypted before they reach the storage adapter, so the backend
 * only ever sees ciphertext — which is what makes a local-disk or S3 driver
 * equally safe at rest.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;

let cachedKey: Buffer | null = null;

/**
 * Resolve the encryption key. In development an unset key derives a stable
 * value from the JWT dev secret so files stay readable across restarts;
 * production refuses to start without an explicit key.
 */
function getKey(): Buffer {
  if (cachedKey) return cachedKey;

  const configured = process.env.FILE_ENCRYPTION_KEY;
  if (configured && configured.length > 0) {
    cachedKey = createHash('sha256').update(configured, 'utf8').digest();
    return cachedKey;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('FILE_ENCRYPTION_KEY is required in production (NFR-S-01)');
  }

  // Deterministic development key: stable across restarts so seeded demo
  // files remain decryptable, but never used outside development.
  cachedKey = createHash('sha256')
    .update('taxvault-development-file-key-do-not-use-in-production', 'utf8')
    .digest();
  return cachedKey;
}

/** Reset the cached key (tests that change FILE_ENCRYPTION_KEY). */
export function resetEncryptionKey(): void {
  cachedKey = null;
}

/** Encrypt a file for storage. Returns IV || tag || ciphertext. */
export function encryptBuffer(plaintext: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

/**
 * Decrypt a blob produced by {@link encryptBuffer}.
 * Throws when the key is wrong or the data was tampered with (GCM auth).
 */
export function decryptBuffer(blob: Buffer): Buffer {
  if (blob.length < IV_BYTES + TAG_BYTES) {
    throw new Error('Encrypted blob is too short to be valid');
  }
  const iv = blob.subarray(0, IV_BYTES);
  const tag = blob.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = blob.subarray(IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** SHA-256 of the *plaintext* file, recorded for duplicate detection (FR-DOC-04). */
export function hashFile(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

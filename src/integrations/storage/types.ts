/**
 * Storage adapter contract (SRS 3.4.2 "Portability").
 *
 * Every provider sits behind this interface so the filesystem driver can be
 * swapped for Backblaze B2 (or any S3-compatible service) by changing
 * configuration only. Only adapters implement file I/O; the rest of the
 * codebase deals in opaque storage keys and Buffers.
 */

export interface PutOptions {
  /** MIME type recorded alongside the object where the provider supports it. */
  contentType?: string;
}

export interface StorageAdapter {
  readonly name: 'local' | 's3';

  /**
   * Store `data` at `key`, overwriting any existing object.
   * Adapters must NOT encrypt here — encryption is applied by the caller so
   * the same ciphertext flows to any backend (NFR-S-01).
   */
  put(key: string, data: Buffer, options?: PutOptions): Promise<void>;

  /** Read the whole object. Throws `StorageNotFoundError` when missing. */
  get(key: string): Promise<Buffer>;

  /** True when an object exists at `key`. */
  exists(key: string): Promise<boolean>;

  /** Remove an object. Removing a missing key is a no-op. */
  delete(key: string): Promise<void>;

  /**
   * Absolute or resolvable location used for local preview/download
   * streaming. S3 adapters may return a presigned URL instead.
   */
  resolveUrl(key: string): Promise<string>;
}

export class StorageNotFoundError extends Error {
  readonly code = 'storage_not_found';
  constructor(key: string) {
    super(`Stored file not found: ${key}`);
    this.name = 'StorageNotFoundError';
  }
}

/**
 * Object key layout (SRS 3.4.2): `tenant id / case id or '-' / document id`.
 * Original file names live only in the database, never in the key.
 */
export function buildObjectKey(
  tenantId: string,
  caseId: string | null | undefined,
  documentId: string,
): string {
  return `${tenantId}/${caseId ?? '-'}/${documentId}`;
}

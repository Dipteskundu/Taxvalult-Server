import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  decryptBuffer,
  encryptBuffer,
  hashFile,
  resetEncryptionKey,
} from '../../src/integrations/storage/encryption.js';
import { LocalStorageAdapter } from '../../src/integrations/storage/local-adapter.js';
import { buildObjectKey, StorageNotFoundError } from '../../src/integrations/storage/types.js';
import { sniffContentType, isAllowedMime } from '../../src/integrations/extract/signature.js';
import { canTransition, CASE_STATUSES } from '../../src/config/tax.js';
import {
  canEditCase,
  canManageCases,
  canPurgeDocuments,
  canUpload,
  isReadOnly,
} from '../../src/middleware/rbac.js';
import { signDocumentFile, verifyDocumentFile } from '../../src/utils/signed-url.js';
import { extractText } from '../../src/integrations/extract/index.js';

// ---------------------------------------------------------------------------
// Encryption (NFR-S-01, SRS 3.4.2)
// ---------------------------------------------------------------------------

describe('file encryption', () => {
  beforeEach(() => resetEncryptionKey());
  afterEach(() => resetEncryptionKey());

  it('round-trips arbitrary bytes', () => {
    const plaintext = Buffer.from('synthetic invoice #42 — ৳1,500.00', 'utf8');
    const blob = encryptBuffer(plaintext);
    // 12-byte IV + 16-byte GCM tag + ciphertext
    expect(blob.length).toBeGreaterThanOrEqual(plaintext.length + 28);
    expect(decryptBuffer(blob).equals(plaintext)).toBe(true);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    const plaintext = Buffer.from('same content');
    expect(encryptBuffer(plaintext).equals(encryptBuffer(plaintext))).toBe(false);
  });

  it('fails authentication when ciphertext is tampered with', () => {
    const blob = encryptBuffer(Buffer.from('secret evidence'));
    blob[blob.length - 1] ^= 0xff;
    expect(() => decryptBuffer(blob)).toThrow();
  });

  it('rejects blobs that are too short', () => {
    expect(() => decryptBuffer(Buffer.alloc(10))).toThrow(/too short/);
  });

  it('hashes deterministically (duplicate detection, FR-DOC-04)', () => {
    const data = Buffer.from('duplicate me');
    expect(hashFile(data)).toBe(hashFile(data));
    expect(hashFile(data)).toHaveLength(64);
    expect(hashFile(data)).not.toBe(hashFile(Buffer.from('different')));
  });
});

// ---------------------------------------------------------------------------
// Content signatures (FR-DOC-03)
// ---------------------------------------------------------------------------

describe('content signature validation', () => {
  it('detects PDF, PNG and JPEG by magic bytes', () => {
    expect(sniffContentType(Buffer.from('%PDF-1.7\n'))?.mimeType).toBe('application/pdf');
    expect(
      sniffContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))?.mimeType,
    ).toBe('image/png');
    expect(sniffContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mimeType).toBe('image/jpeg');
  });

  it('treats a ZIP local header as an OOXML container', () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(sniffContentType(zip)).toEqual({ mimeType: 'application/zip', container: 'zip' });
  });

  it('accepts comma-delimited text as CSV', () => {
    const csv = Buffer.from('invoice_no,amount\nINV-1,1000\n');
    expect(sniffContentType(csv)?.mimeType).toBe('text/csv');
  });

  it('rejects binary content and plain prose', () => {
    expect(sniffContentType(Buffer.from([0x00, 0x01, 0x02, 0x03]))).toBeNull();
    expect(sniffContentType(Buffer.from('just a paragraph with no delimiters at all'))).toBeNull();
  });

  it('only allows the six supported MIME types (FR-DOC-01)', () => {
    expect(isAllowedMime('application/pdf')).toBe(true);
    expect(isAllowedMime('image/png')).toBe(true);
    expect(isAllowedMime('image/jpeg')).toBe(true);
    expect(isAllowedMime('text/csv')).toBe(true);
    expect(
      isAllowedMime(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe(true);
    expect(isAllowedMime('application/x-msdownload')).toBe(false);
    expect(isAllowedMime('text/html')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Local storage adapter
// ---------------------------------------------------------------------------

describe('local storage adapter', () => {
  let dir: string;
  let adapter: LocalStorageAdapter;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'taxvault-store-'));
    adapter = new LocalStorageAdapter(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores and reads back bytes at a nested key', async () => {
    const key = buildObjectKey('tenant-1', 'case-1', 'doc-1');
    expect(key).toBe('tenant-1/case-1/doc-1');

    await adapter.put(key, Buffer.from('ciphertext'));
    expect(await adapter.exists(key)).toBe(true);
    expect((await adapter.get(key)).toString()).toBe('ciphertext');

    // Nested directories were created under the root only.
    const top = await readdir(dir);
    expect(top).toEqual(['tenant-1']);
  });

  it('uses "-" for the case segment when no case is set', () => {
    expect(buildObjectKey('t', null, 'd')).toBe('t/-/d');
    expect(buildObjectKey('t', undefined, 'd')).toBe('t/-/d');
  });

  it('throws StorageNotFoundError for a missing key', async () => {
    await expect(adapter.get('nope/missing/file')).rejects.toBeInstanceOf(StorageNotFoundError);
  });

  it('rejects path traversal in keys', async () => {
    await expect(adapter.put('../escape', Buffer.from('x'))).rejects.toThrow(/Invalid storage key/);
    await expect(adapter.get('a/../../b')).rejects.toThrow();
    await expect(adapter.put('/absolute/path', Buffer.from('x'))).rejects.toThrow();
  });

  it('delete is idempotent', async () => {
    await adapter.put('t/-/d', Buffer.from('x'));
    await adapter.delete('t/-/d');
    await expect(adapter.delete('t/-/d')).resolves.toBeUndefined();
    expect(await adapter.exists('t/-/d')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Case status machine (FR-CASE-02, FR-CASE-06)
// ---------------------------------------------------------------------------

describe('case status transitions', () => {
  it('allows the documented happy path', () => {
    expect(canTransition('open', 'in_review')).toBe(true);
    expect(canTransition('in_review', 'response_submitted')).toBe(true);
    expect(canTransition('response_submitted', 'closed')).toBe(true);
    expect(canTransition('closed', 'reopened')).toBe(true);
    expect(canTransition('reopened', 'open')).toBe(true);
  });

  it('rejects skipping and backwards jumps', () => {
    // Closing straight from Open is allowed (a withdrawn case never needs
    // review), but skipping the review/response stages is not.
    expect(canTransition('open', 'in_review')).toBe(true);
    expect(canTransition('open', 'response_submitted')).toBe(false);
    expect(canTransition('closed', 'in_review')).toBe(false);
    expect(canTransition('closed', 'open')).toBe(false);
    expect(canTransition('reopened', 'response_submitted')).toBe(false);
    expect(canTransition('closed', 'reopened')).toBe(true);
  });

  it('never allows a transition to an unknown state', () => {
    for (const from of CASE_STATUSES) {
      expect(canTransition(from, 'archived' as never)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// RBAC helpers (FR-AUTH-04, SRS 2.3)
// ---------------------------------------------------------------------------

describe('vault RBAC', () => {
  it('case leads manage cases; analysts and auditors do not', () => {
    expect(canManageCases('system_admin')).toBe(true);
    expect(canManageCases('org_admin')).toBe(true);
    expect(canManageCases('tax_manager')).toBe(true);
    expect(canManageCases('tax_analyst')).toBe(false);
    expect(canManageCases('external_auditor')).toBe(false);
  });

  it('uploaders include analysts but exclude auditors', () => {
    expect(canUpload('tax_analyst')).toBe(true);
    expect(canUpload('tax_manager')).toBe(true);
    expect(canUpload('external_auditor')).toBe(false);
  });

  it('only admins purge permanently (FR-DOC-10)', () => {
    expect(canPurgeDocuments('org_admin')).toBe(true);
    expect(canPurgeDocuments('system_admin')).toBe(true);
    expect(canPurgeDocuments('tax_manager')).toBe(false);
    expect(canPurgeDocuments('tax_analyst')).toBe(false);
  });

  it('analysts edit only assigned cases (FR-ORG-03)', () => {
    const analyst = 'analyst-1';
    expect(canEditCase('tax_analyst', [analyst], analyst)).toBe(true);
    expect(canEditCase('tax_analyst', ['someone-else'], analyst)).toBe(false);
    expect(canEditCase('tax_manager', [], analyst)).toBe(true);
    expect(canEditCase('external_auditor', [analyst], analyst)).toBe(false);
    expect(canEditCase('system_admin', [], analyst)).toBe(true);
  });

  it('marks external auditors read-only', () => {
    expect(isReadOnly('external_auditor')).toBe(true);
    expect(isReadOnly('tax_analyst')).toBe(false);
    expect(isReadOnly('org_admin')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Signed URLs (NFR-S-04, NFR-S-02)
// ---------------------------------------------------------------------------

describe('signed file urls', () => {
  const doc = '11111111-2222-3333-4444-555555555555';
  const tenantA = 'aaaaaaaa-1111-1111-1111-111111111111';
  const tenantB = 'bbbbbbbb-2222-2222-2222-222222222222';

  it('verifies a freshly signed token', () => {
    const { path: signedPath } = signDocumentFile(doc, tenantA);
    const exp = Number.parseInt(signedPath.match(/exp=(\d+)/)![1]!, 10);
    const sig = signedPath.match(/sig=([0-9a-f]+)/)![1]!;
    expect(verifyDocumentFile(doc, tenantA, exp, sig)).toBe(true);
  });

  it('rejects a token bound to a different tenant (NFR-S-02)', () => {
    const { path: signedPath } = signDocumentFile(doc, tenantA);
    const exp = Number.parseInt(signedPath.match(/exp=(\d+)/)![1]!, 10);
    const sig = signedPath.match(/sig=([0-9a-f]+)/)![1]!;
    expect(verifyDocumentFile(doc, tenantB, exp, sig)).toBe(false);
  });

  it('rejects a token for a different document', () => {
    const { path: signedPath } = signDocumentFile(doc, tenantA);
    const exp = Number.parseInt(signedPath.match(/exp=(\d+)/)![1]!, 10);
    const sig = signedPath.match(/sig=([0-9a-f]+)/)![1]!;
    expect(verifyDocumentFile('99999999-9999-9999-9999-999999999999', tenantA, exp, sig)).toBe(
      false,
    );
  });

  it('expires after the TTL', () => {
    const { path: signedPath } = signDocumentFile(doc, tenantA, 60);
    const exp = Number.parseInt(signedPath.match(/exp=(\d+)/)![1]!, 10);
    const sig = signedPath.match(/sig=([0-9a-f]+)/)![1]!;
    expect(verifyDocumentFile(doc, tenantA, exp, sig, exp + 1)).toBe(false);
    expect(verifyDocumentFile(doc, tenantA, exp, sig, exp - 1)).toBe(true);
  });

  it('rejects malformed signatures', () => {
    expect(verifyDocumentFile(doc, tenantA, Math.floor(Date.now() / 1000) + 60, '')).toBe(false);
    expect(
      verifyDocumentFile(doc, tenantA, Math.floor(Date.now() / 1000) + 60, 'zz'.repeat(32)),
    ).toBe(false);
    expect(
      verifyDocumentFile(doc, tenantA, Number.NaN, 'ab'.repeat(32)),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Extraction dispatcher (FR-DOC-07)
// ---------------------------------------------------------------------------

/**
 * A structurally valid single-page PDF whose content stream is empty —
 * the shape of a scanned page with no text layer.
 */
function buildPdfWithoutText(): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

describe('text extraction dispatcher', () => {
  it('extracts text from a real PDF', async () => {
    // Minimal one-page PDF with an extractable text-showing operator.
    const pdf = Buffer.from(
      '%PDF-1.4\n' +
        '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
        '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
        '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
        '4 0 obj<</Length 60>>stream\n' +
        'BT /F1 12 Tf 72 720 Td (Synthetic TaxVault evidence) Tj ET\n' +
        'endstream\nendobj\n' +
        '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
        'trailer<</Root 1 0 R/Size 6>>\n%%EOF\n',
      'latin1',
    );

    const result = await extractText(pdf, 'application/pdf');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toContain('Synthetic TaxVault evidence');
      expect(result.method).toBe('native');
    }
  });

  it('flags a PDF with no text layer as needing OCR', async () => {
    const result = await extractText(buildPdfWithoutText(), 'application/pdf');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('needs_ocr');
  });

  it('extracts CSV rows', async () => {
    const csv = Buffer.from('invoice_no,amount\nINV-001,1500\nINV-002,2200\n');
    const result = await extractText(csv, 'text/csv');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toContain('INV-001');
      expect(result.text).toContain('2200');
    }
  });

  it('reports unsupported types instead of throwing', async () => {
    const result = await extractText(Buffer.from('MZ\x90\x00'), 'application/x-msdownload');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unsupported_type');
  });
});

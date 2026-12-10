/**
 * Content-signature (magic byte) validation for uploads (FR-DOC-03).
 *
 * Files are validated by what they *are*, not by what their extension claims.
 * Returns the canonical MIME type when the signature matches an allowed
 * format, otherwise `null` so the caller can reject with a clear message.
 */

export interface SignatureResult {
  mimeType: string;
  /** Container format, used to disambiguate OOXML types (docx vs xlsx). */
  container: 'pdf' | 'png' | 'jpeg' | 'zip' | 'text';
}

const ALLOWED = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
]);

export function isAllowedMime(mimeType: string): boolean {
  return ALLOWED.has(mimeType);
}

export function allowedMimeTypes(): string[] {
  return [...ALLOWED];
}

function startsWith(buf: Buffer, bytes: readonly number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

/**
 * Detect the real type from the file's leading bytes.
 *
 * - `%PDF` → application/pdf
 * - PNG signature → image/png
 * - JPEG SOI (`FF D8 FF`) → image/jpeg
 * - ZIP local header (`PK\x03\x04`) → OOXML container; the caller confirms
 *   docx vs xlsx by successfully parsing it (both are ZIP archives)
 * - Otherwise, if the content decodes as UTF-8 text with a plausible
 *   delimiter, treat it as CSV
 */
export function sniffContentType(data: Buffer): SignatureResult | null {
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46])) {
    return { mimeType: 'application/pdf', container: 'pdf' };
  }
  if (
    startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return { mimeType: 'image/png', container: 'png' };
  }
  if (startsWith(data, [0xff, 0xd8, 0xff])) {
    return { mimeType: 'image/jpeg', container: 'jpeg' };
  }
  if (startsWith(data, [0x50, 0x4b, 0x03, 0x04])) {
    return { mimeType: 'application/zip', container: 'zip' };
  }
  if (looksLikeCsv(data)) {
    return { mimeType: 'text/csv', container: 'text' };
  }
  return null;
}

/** CSV heuristic: decodes as UTF-8 and contains a delimiter on the first line. */
function looksLikeCsv(data: Buffer): boolean {
  const sample = data.subarray(0, 4096);
  // Reject if there are NUL bytes (binary content).
  if (sample.includes(0)) return false;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(sample);
  } catch {
    return false;
  }
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.trim().length === 0) return false;
  return firstLine.includes(',') || firstLine.includes(';') || firstLine.includes('\t');
}

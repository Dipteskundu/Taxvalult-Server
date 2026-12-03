/**
 * Native PDF text extraction (FR-DOC-07).
 * Uses pdf-parse v2's `PDFParse` class.
 */
import { PDFParse } from 'pdf-parse';

export async function extractPdfText(data: Buffer): Promise<string> {
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return normalize(stripPageMarkers(result?.text ?? ''));
  } finally {
    await parser.destroy();
  }
}

/**
 * pdf-parse v2 appends `-- 1 of 3 --` markers between pages. They are
 * artefacts of extraction, not document content, and must not count as text
 * (otherwise a scanned PDF with no text layer would look non-empty).
 */
export function stripPageMarkers(text: string): string {
  return text.replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '');
}

/** Collapse whitespace runs and trim; keeps page breaks as blank lines. */
export function normalize(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

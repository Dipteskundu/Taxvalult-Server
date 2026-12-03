/**
 * DOCX text extraction (FR-DOC-07) via mammoth.
 */
import mammoth from 'mammoth';
import { normalize } from './pdf.js';

export async function extractDocxText(data: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: data });
  return normalize(result.value ?? '');
}

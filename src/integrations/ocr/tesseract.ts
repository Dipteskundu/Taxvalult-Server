/**
 * OCR for raster images (FR-DOC-07).
 *
 * Slice A scope: PNG and JPEG only, via tesseract.js (offline, free tier).
 * Scanned PDFs with no text layer are reported as `needs_ocr` by the
 * extraction index and can be retried once the PDF rendering pipeline lands.
 */
import { createWorker } from 'tesseract.js';
import { logger } from '../../config/logger.js';
import { normalize } from '../extract/pdf.js';

/** Thrown when an image yields no recognizable text. */
export class OcrNoTextError extends Error {
  readonly code = 'ocr_no_text';
  constructor() {
    super('No text could be recognised in this image');
    this.name = 'OcrNoTextError';
  }
}

export async function ocrImage(data: Buffer, mimeType: string): Promise<string> {
  const worker = await createWorker('eng');
  try {
    const {
      data: { text },
    } = await worker.recognize(data);
    const cleaned = normalize(text ?? '');
    if (cleaned.length === 0) throw new OcrNoTextError();
    return cleaned;
  } catch (err) {
    if (err instanceof OcrNoTextError) throw err;
    logger.warn({ err, mimeType }, 'ocr failed');
    throw err;
  } finally {
    await worker.terminate();
  }
}

/**
 * Text extraction dispatcher (FR-DOC-07, SRS 3.2 step 3).
 *
 * Picks the right extractor from the *validated* MIME type, never from the
 * original file name. Returns `text` on success, or a structured failure the
 * worker records against the document status.
 */
import { logger } from '../../config/logger.js';
import { extractPdfText } from './pdf.js';
import { extractDocxText } from './docx.js';
import { extractCsvText, extractXlsxText } from './xlsx.js';
import { ocrImage } from '../ocr/tesseract.js';

export type ExtractionFailureReason =
  | 'needs_ocr'
  | 'no_text_found'
  | 'parse_failed'
  | 'unsupported_type';

export interface ExtractionSuccess {
  ok: true;
  text: string;
  method: 'native' | 'ocr';
  /**
   * Page-split text for search chunking (SRS 3.2 step 4, FR-SEARCH-04).
   * Only PDFs have real page numbers; every other format chunks as page 1.
   */
  pages?: { page: number; text: string }[];
}

export interface ExtractionFailure {
  ok: false;
  reason: ExtractionFailureReason;
  message: string;
}

export type ExtractionResult = ExtractionSuccess | ExtractionFailure;

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg']);

export async function extractText(
  data: Buffer,
  mimeType: string,
): Promise<ExtractionResult> {
  try {
    if (mimeType === 'application/pdf') {
      const { text, pages } = await extractPdfText(data);
      if (text.length === 0) {
        return {
          ok: false,
          reason: 'needs_ocr',
          message:
            'This PDF has no text layer (it looks scanned). OCR for scanned PDFs is coming — retry after adding a text layer.',
        };
      }
      return { ok: true, text, method: 'native', pages };
    }

    if (
      mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const text = await extractDocxText(data);
      return text.length > 0
        ? { ok: true, text, method: 'native' }
        : { ok: false, reason: 'no_text_found', message: 'No text found in this document.' };
    }

    if (mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      const text = extractXlsxText(data);
      return text.length > 0
        ? { ok: true, text, method: 'native' }
        : { ok: false, reason: 'no_text_found', message: 'No cells found in this workbook.' };
    }

    if (mimeType === 'text/csv') {
      const text = extractCsvText(data);
      return text.length > 0
        ? { ok: true, text, method: 'native' }
        : { ok: false, reason: 'no_text_found', message: 'No rows found in this CSV.' };
    }

    if (IMAGE_MIMES.has(mimeType)) {
      try {
        const text = await ocrImage(data, mimeType);
        return { ok: true, text, method: 'ocr' };
      } catch (err) {
        if ((err as { code?: string }).code === 'ocr_no_text') {
          return {
            ok: false,
            reason: 'no_text_found',
            message: 'No readable text was recognised in this image.',
          };
        }
        throw err;
      }
    }

    return {
      ok: false,
      reason: 'unsupported_type',
      message: `Text extraction is not supported for ${mimeType}.`,
    };
  } catch (err) {
    logger.warn({ err, mimeType }, 'text extraction failed');
    return {
      ok: false,
      reason: 'parse_failed',
      message: 'The file could not be parsed. It may be corrupt or password-protected.',
    };
  }
}

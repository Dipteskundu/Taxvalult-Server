import multer from 'multer';
import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import { env } from '../config/env.js';
import { allowedMimeTypes, sniffContentType } from '../integrations/extract/signature.js';

/**
 * Multipart upload handling (FR-DOC-01, FR-DOC-02, FR-DOC-03).
 *
 * Files are buffered in memory (bounded by UPLOAD_MAX_MB) so the worker can
 * hash, encrypt and parse them without a temp-file lifecycle. Type checking
 * happens in `validateUploads` against the *content*, not the extension.
 */

export interface UploadedFile {
  buffer: Buffer;
  originalName: string;
  mimeType: string; // validated, canonical type
  sizeBytes: number;
}

const storage = multer.memoryStorage();

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: env.UPLOAD_MAX_MB * 1024 * 1024,
    files: env.UPLOAD_MAX_FILES,
    fields: 30,
  },
}).array('files', env.UPLOAD_MAX_FILES);

/**
 * Express-compatible wrapper: converts multer's callback style into the
 * promise style the rest of the codebase uses, and maps errors to ApiErrors
 * with messages a user can act on.
 */
export function handleUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    uploadMiddleware(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      const multerErr = err as { code?: string; message?: string };
      if (multerErr.code === 'LIMIT_FILE_SIZE') {
        reject(
          ApiError.badRequest(
            `Each file must be ${env.UPLOAD_MAX_MB} MB or smaller (FR-DOC-02).`,
          ),
        );
        return;
      }
      if (multerErr.code === 'LIMIT_FILE_COUNT') {
        reject(
          ApiError.badRequest(`Upload at most ${env.UPLOAD_MAX_FILES} files at a time.`),
        );
        return;
      }
      reject(ApiError.badRequest(multerErr.message ?? 'Upload failed.'));
    });
  });
}

/**
 * Validate every buffered file by content signature (FR-DOC-03) and return
 * them with their canonical MIME type. Throws a single 400 listing the
 * offending files so the UI can show one clear message.
 */
export function validateUploads(req: Request): UploadedFile[] {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    throw ApiError.badRequest('Choose at least one file to upload.');
  }

  const allowed = allowedMimeTypes();
  const rejected: string[] = [];

  const validated: UploadedFile[] = [];
  for (const file of files) {
    const sniffed = sniffContentType(file.buffer);
    if (!sniffed || !allowed.includes(resolveOoxmlMime(file, sniffed.mimeType))) {
      rejected.push(file.originalname);
      continue;
    }
    validated.push({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: resolveOoxmlMime(file, sniffed.mimeType),
      sizeBytes: file.size,
    });
  }

  if (rejected.length > 0) {
    throw ApiError.badRequest(
      `Unsupported file type. TaxVault accepts PDF, DOCX, XLSX, CSV, PNG and JPG — rejected: ${rejected.join(', ')}`,
      { rejected, allowed },
    );
  }
  return validated;
}

/**
 * ZIP containers are ambiguous: both .docx and .xlsx start with `PK`.
 * We hand the parser a chance later; here we trust the declared extension
 * only *after* the ZIP signature has already been confirmed above.
 */
function resolveOoxmlMime(file: Express.Multer.File, sniffedMime: string): string {
  if (sniffedMime !== 'application/zip') return sniffedMime;
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (name.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  // A ZIP that is neither: reject rather than guess.
  return 'application/zip';
}

import type { Request, Response } from 'express';
import { ApiError } from '../../utils/errors.js';
import { validatedQuery } from '../../middleware/validate.js';
import * as service from './service.js';
import type {
  AssignChecklistItemInput,
  ConfirmItemsInput,
  CreateDocumentNoticeInput,
  CreatePasteNoticeInput,
  ListNoticesQuery,
} from './schema.js';

function actor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/** POST /api/v1/notices - paste a notice into a case (FR-NOTICE-01). */
export async function createPaste(req: Request, res: Response): Promise<void> {
  res.status(201).json(await service.createFromPaste(actor(req), req.body as CreatePasteNoticeInput, req.ip ?? null));
}

/** POST /api/v1/notices/from-document - intake from an uploaded document (FR-NOTICE-01). */
export async function createFromDocument(req: Request, res: Response): Promise<void> {
  res
    .status(201)
    .json(await service.createFromDocument(actor(req), req.body as CreateDocumentNoticeInput, req.ip ?? null));
}

/** GET /api/v1/notices?caseId= - list notices (FR-NOTICE-01). */
export async function listNotices(req: Request, res: Response): Promise<void> {
  res.json(await service.list(actor(req), validatedQuery<ListNoticesQuery>(req)));
}

/** GET /api/v1/notices/:id - notice + extracted items + checklist. */
export async function getNotice(req: Request, res: Response): Promise<void> {
  res.json(await service.getDetail(actor(req), String(req.params.id ?? '')));
}

/** POST /api/v1/notices/:id/extract - AI extraction as suggestions (FR-NOTICE-02). */
export async function extract(req: Request, res: Response): Promise<void> {
  res.json(await service.runExtraction(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** PATCH /api/v1/notices/:id/items - save the human-confirmed item set (FR-NOTICE-02). */
export async function confirmItems(req: Request, res: Response): Promise<void> {
  res.json(
    await service.confirmItems(actor(req), String(req.params.id ?? ''), req.body as ConfirmItemsInput, req.ip ?? null),
  );
}

/** POST /api/v1/notices/:id/checklist/build - match requests to vault documents (FR-NOTICE-03). */
export async function buildChecklist(req: Request, res: Response): Promise<void> {
  res.json(await service.buildChecklist(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

/** PATCH /api/v1/notices/:id/checklist/:itemId - assign / due date / status (FR-NOTICE-04). */
export async function assignItem(req: Request, res: Response): Promise<void> {
  res.json(
    await service.assignItem(
      actor(req),
      String(req.params.id ?? ''),
      String(req.params.itemId ?? ''),
      req.body as AssignChecklistItemInput,
      req.ip ?? null,
    ),
  );
}

/** GET /api/v1/notices/:id/response-index - exportable document index (FR-NOTICE-05). */
export async function responseIndex(req: Request, res: Response): Promise<void> {
  res.json(await service.responseIndex(actor(req), String(req.params.id ?? '')));
}

/** GET /api/v1/notices/:id/response-index.csv - CSV download (FR-NOTICE-05). */
export async function responseIndexCsv(req: Request, res: Response): Promise<void> {
  const csv = await service.responseIndexCsv(actor(req), String(req.params.id ?? ''));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="response-index.csv"');
  res.status(200).end(csv);
}

/** POST /api/v1/notices/:id/cover-summary - draft for human editing (FR-NOTICE-06). */
export async function coverSummary(req: Request, res: Response): Promise<void> {
  res.json(await service.draftCoverSummary(actor(req), String(req.params.id ?? ''), req.ip ?? null));
}

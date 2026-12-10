import type { Request, Response } from 'express';
import { ApiError } from '../../utils/errors.js';
import { validatedQuery } from '../../middleware/validate.js';
import * as service from './service.js';
import type { ApplyGapInput, CreateTemplateInput, SetOverrideInput } from './schema.js';

function actor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

/** GET /api/v1/gap-analysis/templates - built-in + tenant templates (FR-GAP-01). */
export async function listTemplates(req: Request, res: Response): Promise<void> {
  res.json(await service.listTemplates(actor(req)));
}

/** POST /api/v1/gap-analysis/templates - create a tenant template (FR-GAP-01). */
export async function createTemplate(req: Request, res: Response): Promise<void> {
  res.status(201).json(await service.createTemplate(actor(req), req.body as CreateTemplateInput, req.ip ?? null));
}

/** POST /api/v1/gap-analysis/apply - compute completeness for a case (FR-GAP-02..04). */
export async function apply(req: Request, res: Response): Promise<void> {
  res.json(await service.applyGap(actor(req), req.body as ApplyGapInput));
}

/** POST /api/v1/gap-analysis/overrides - mark an item present/missing/N/A by hand. */
export async function setOverride(req: Request, res: Response): Promise<void> {
  res.json(await service.setOverride(actor(req), req.body as SetOverrideInput, req.ip ?? null));
}

/** GET /api/v1/gap-analysis/export-missing.csv?caseId=&year=&templateId= (FR-GAP-05). */
export async function exportMissing(req: Request, res: Response): Promise<void> {
  const query = validatedQuery<ApplyGapInput>(req);
  const csv = await service.exportMissingCsv(actor(req), query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="gap-missing-items.csv"');
  res.status(200).end(csv);
}

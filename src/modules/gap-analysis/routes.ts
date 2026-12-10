import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { apply, createTemplate, exportMissing, listTemplates, setOverride } from './controller.js';
import { applyGapSchema, createTemplateSchema, setOverrideSchema } from './schema.js';

export const gapAnalysisRouter = Router();

gapAnalysisRouter.get('/templates', requireAuth, listTemplates);
gapAnalysisRouter.post('/templates', requireAuth, validateBody(createTemplateSchema), createTemplate);
gapAnalysisRouter.post('/apply', requireAuth, validateBody(applyGapSchema), apply);
gapAnalysisRouter.post('/overrides', requireAuth, validateBody(setOverrideSchema), setOverride);
gapAnalysisRouter.get('/export-missing.csv', requireAuth, validateQuery(applyGapSchema), exportMissing);

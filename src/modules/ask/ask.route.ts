import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth } from '../../middleware/auth.js';

export const askRouter = Router();

askRouter.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { q } = req.body as { q: string };

    if (!q?.trim()) {
      res.status(400).json({ error: 'Question is required' });
      return;
    }

    // Placeholder response - RAG implementation will be added later
    res.json({
      question: q,
      answer:
        'Answer placeholder - RAG not yet fully implemented. Please try the search feature to find relevant documents first.',
      citations: [],
      insufficient: false,
      disclaimer:
        'TaxVault does not provide legal or tax advice. This is a demo using synthetic data.',
    });
  } catch (err) {
    console.error('Q&A error:', err);
    res.status(500).json({ error: 'Failed to process question' });
  }
});

askRouter.get('/health', requireAuth, (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

import { Request, Response } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import {
  saveNotice,
  extractNoticeItems,
  buildChecklist,
  generateResponseIndex,
  draftCoverSummary,
} from './service.js';
import type { Notice, NoticeRequest } from './schema.js';

/** POST /api/v1/notice (FR-NOTICE-01).
 * Upload or paste an audit notice into a case.
 * Body: { caseId, noticeText }
 */
export async function createNoticeController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { caseId, noticeText } = req.body as {
      caseId: string;
      noticeText: string;
    };

    if (!caseId || !noticeText) {
      res.status(400).json({ error: 'caseId and noticeText are required' });
      return;
    }

    // Save the notice
    const notice = await saveNotice({
      caseId,
      extractedText: noticeText,
      status: 'pending',
    });

    // Extract notice items using AI
    const { items, extractedText } = await extractNoticeItems(noticeText, caseId);

    // Build checklist from extracted items
    const { checklistItems, presentCount, missingCount } = await buildChecklist(
      caseId,
      items,
    );

    res.json({
      success: true,
      notice: {
        id: notice.id,
        caseId,
        title: `Audit notice - ${new Date().toLocaleDateString()}`,
        status: notice.status,
        extractedText: extractedText,
      },
      extractedItems: items,
      checklist: checklistItems,
      presentCount,
      missingCount,
    });
  } catch (err) {
    console.error('Create notice error:', err);
    res.status(500).json({ error: 'Failed to create notice' });
  }
}

/** GET /api/v1/notice/analysis (FR-NOTICE-03/04/05/06).
 * Get notice analysis for a case and year.
 * Query: caseId, year
 */
export async function getAnalysisController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { caseId, year } = req.query as {
      caseId: string;
      year: number;
    };

    if (!caseId || !year) {
      res.status(400).json({ error: 'caseId and year are required' });
      return;
    }

    // Generate response index
    const responseIndex = await generateResponseIndex(caseId, year);

    // Draft cover summary
    const { caseId: cid, year: y, summary, confidence } = await draftCoverSummary(
      caseId,
      year,
    );

    res.json({
      success: true,
      responseIndex,
      coverSummary: {
        caseId: cid,
        year: y,
        summary,
        confidence,
      },
    });
  } catch (err) {
    console.error('Get notice analysis error:', err);
    res.status(500).json({ error: 'Failed to get notice analysis' });
  }
}

/** POST /api/v1/notice/items (FR-NOTICE-04).
 * Assign items to team members with due dates.
 * Body: { noticeId, itemId, assignedTo, dueDate }
 */
export async function assignItemController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { noticeId, itemId, assignedTo, dueDate } = req.body as {
      noticeId: string;
      itemId: string;
      assignedTo?: string;
      dueDate?: string;
    };

    if (!noticeId || !itemId) {
      res.status(400).json({ error: 'noticeId and itemId are required' });
      return;
    }

    // In a full implementation, this would update the notice item assignment
    // and due date in the database.

    res.json({
      success: true,
      noticeId,
      itemId,
      assignedTo,
      dueDate,
      message: 'Item assignment updated',
    });
  } catch (err) {
    console.error('Assign item error:', err);
    res.status(500).json({ error: 'Failed to assign item' });
  }
}

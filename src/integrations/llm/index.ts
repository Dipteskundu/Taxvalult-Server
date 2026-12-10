import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  MockLlmAdapter,
  type LlmAdapter,
  type QaAnswer,
  type RetrievedPassage,
} from './adapter.js';

/**
 * Gemini-backed adapter (SRS 3.4.3). Activated only when GEMINI_API_KEY is
 * set; every call is wrapped so provider failures degrade to a safe refusal
 * rather than an unhandled error.
 */
class GeminiAdapter implements LlmAdapter {
  readonly name = 'gemini';
  readonly model = env.LLM_PRIMARY_MODEL;
  private client: GoogleGenAI;

  constructor() {
    this.client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }

  async answerFromPassages(
    question: string,
    passages: RetrievedPassage[],
  ): Promise<QaAnswer> {
    if (passages.length === 0) {
      return {
        answer:
          'I could not find supporting evidence for that question in the selected scope. Try broadening the scope or uploading the relevant documents.',
        citations: [],
        insufficient: true,
      };
    }

    const context = passages
      .map(
        (p) =>
          `[${p.id}] ${p.documentTitle}, page ${p.page}:\n${p.text}`,
      )
      .join('\n\n');

    const prompt = [
      'You are TaxVault, a tax evidence assistant. Answer ONLY from the passages below.',
      'Cite sources using their bracketed ids like [P1].',
      'If the passages are insufficient, say so explicitly instead of guessing.',
      'TaxVault does not give legal or tax advice; state that your answer is a document summary.',
      '',
      'PASSAGES:',
      context,
      '',
      `QUESTION: ${question}`,
    ].join('\n');

    try {
      const response = await this.client.models.generateContent({
        model: env.LLM_PRIMARY_MODEL,
        contents: prompt,
      });
      const text = response.text ?? '';
      const usedIds = passages
        .filter((p) => text.includes(p.id))
        .map((p) => p.id);
      return {
        answer: text,
        citations: passages
          .filter((p) => usedIds.includes(p.id))
          .map((p) => ({
            passageId: p.id,
            documentTitle: p.documentTitle,
            page: p.page,
            quote: p.text.slice(0, 160),
          })),
        insufficient: text.toLowerCase().includes('could not find'),
      };
    } catch (err) {
      logger.warn({ err }, 'gemini call failed; refusing safely (FR-QA-03)');
      return {
        answer:
          'The AI provider is unavailable right now, so I cannot answer with citations. Please try again shortly.',
        citations: [],
        insufficient: true,
      };
    }
  }

  async generateText(prompt: string): Promise<string> {
    try {
      const response = await this.client.models.generateContent({
        model: env.LLM_PRIMARY_MODEL,
        contents: prompt,
      });
      return response.text ?? '';
    } catch (err) {
      logger.warn({ err }, 'gemini generation failed; caller will fall back');
      return '';
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    try {
      const response = await this.client.models.embedContent({
        model: env.EMBEDDING_MODEL,
        contents: texts,
      });
      const embeddings = response.embeddings;
      if (!embeddings || embeddings.length !== texts.length) {
        throw new Error('embedding count mismatch');
      }
      return embeddings.map((e) => e.values ?? []);
    } catch (err) {
      logger.warn({ err }, 'gemini embedding failed; falling back to mock vectors');
      return new MockLlmAdapter().embed(texts);
    }
  }
}

let cached: LlmAdapter | null = null;

/** Returns Gemini when configured, otherwise the deterministic mock. */
export function getLlmAdapter(): LlmAdapter {
  if (cached) return cached;
  if (env.GEMINI_API_KEY) {
    try {
      cached = new GeminiAdapter();
      logger.info({ model: env.LLM_PRIMARY_MODEL }, 'LLM adapter: gemini');
      return cached;
    } catch (err) {
      logger.warn({ err }, 'failed to init gemini adapter; using mock');
    }
  }
  cached = new MockLlmAdapter();
  logger.info('LLM adapter: mock (no GEMINI_API_KEY set)');
  return cached;
}

/** Test seam: reset the cached adapter. */
export function resetLlmAdapter(): void {
  cached = null;
}

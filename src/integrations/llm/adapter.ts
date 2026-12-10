/**
 * Provider-agnostic LLM interface (SRS 3.1: "LLM and embeddings accessed via
 * an abstraction so providers can be swapped"). Phase 1 ships the interface
 * plus a deterministic mock; the Gemini implementation activates as soon as
 * GEMINI_API_KEY is present.
 */
export interface RetrievedPassage {
  id: string;
  documentId: string;
  documentTitle: string;
  page: number;
  text: string;
}

export interface QaAnswer {
  answer: string;
  citations: { passageId: string; documentTitle: string; page: number; quote: string }[];
  /** true when the provider declined for lack of evidence (FR-QA-03). */
  insufficient: boolean;
}

export interface LlmAdapter {
  readonly name: string;
  readonly model: string;
  /** Answer strictly from the provided passages (FR-QA-02, AI-04). */
  answerFromPassages(question: string, passages: RetrievedPassage[]): Promise<QaAnswer>;
  /** Embed a batch of texts for semantic search (phase 2). */
  embed(texts: string[]): Promise<number[][]>;
  /**
   * Free-form generation for structured drafting tasks (notice extraction,
   * cover summaries). Returns '' when unavailable so callers can fall back
   * to deterministic logic instead of failing.
   */
  generateText(prompt: string): Promise<string>;
}

/** Deterministic offline provider so the app always runs without a key. */
export class MockLlmAdapter implements LlmAdapter {
  readonly name = 'mock';
  readonly model = 'mock-deterministic';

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
    const top = passages[0];
    return {
      answer:
        `Based on the retrieved evidence, here is what the documents say about "${question.slice(0, 80)}": ` +
        `"${top.text.slice(0, 240)}..." (see ${top.documentTitle}, page ${top.page}). ` +
        '[Demo mode: connect a Gemini API key for real model answers.]',
      citations: [
        {
          passageId: top.id,
          documentTitle: top.documentTitle,
          page: top.page,
          quote: top.text.slice(0, 160),
        },
      ],
      insufficient: false,
    };
  }

  async generateText(_prompt: string): Promise<string> {
    return ''; // deterministic fallback lives in the calling service
  }

  async embed(texts: string[]): Promise<number[][]> {
    // Stable pseudo-embeddings from a simple hash: same input -> same vector.
    return texts.map((text) => {
      const vector = new Array<number>(64).fill(0);
      for (let i = 0; i < text.length; i += 1) {
        const idx = text.charCodeAt(i) % 64;
        vector[idx] += 1;
      }
      const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
      return vector.map((v) => v / norm);
    });
  }
}

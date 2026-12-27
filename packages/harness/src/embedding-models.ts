/** The models that place a text by its meaning: what each asks for, and what is fetched of it. */

export interface EmbeddingModel {
  /** Its name at huggingface.co: vectors are stored under it, and never read with those of another. */
  readonly id: string;
  readonly dimension: number;
  /** The build of the weights that the runtime reads, and the files of it. */
  readonly dtype: string;
  readonly weights: readonly string[];
  readonly licence: string;
  /**
   * How often the passage that answers was among the first five, of 100 questions, in our test (ADR-0018, 2026-12-26): 260
   * questions that readers wrote about 50 open papers, each looked for in the PDF of its paper.
   */
  readonly found: number;
  /** Passages that it reads in a second on the computer of the test, an old laptop with no graphics card. */
  readonly pace: number;
  /** What is fetched, rounded. */
  readonly bytes: number;
  /** Passages computed together. A batch is as slow as its longest text for each of them. */
  readonly batch: number;
  /** The model gives one vector for a text by itself; without it, the mean of those of its words is taken. */
  readonly whole: boolean;
  passage(text: string, title: string | undefined): string;
  query(text: string): string;
}

const GEMMA: EmbeddingModel = {
  id: "onnx-community/embeddinggemma-300m-ONNX",
  dimension: 768,
  dtype: "q4",
  weights: ["onnx/model_q4.onnx", "onnx/model_q4.onnx_data"],
  licence: "Gemma Terms of Use",
  found: 75,
  pace: 3,
  bytes: 218_000_000,
  batch: 1,
  whole: true,
  passage: (text, title) => `title: ${title ?? "none"} | text: ${text}`,
  query: (text) => `task: search result | query: ${text}`,
};
const E5: EmbeddingModel = {
  id: "Xenova/multilingual-e5-small",
  dimension: 384,
  dtype: "q8",
  weights: ["onnx/model_quantized.onnx"],
  licence: "MIT",
  found: 62,
  pace: 17,
  bytes: 118_000_000,
  batch: 16,
  whole: false,
  passage: (text) => `passage: ${text}`,
  query: (text) => `query: ${text}`,
};

export const DEFAULT_EMBEDDING_MODEL = GEMMA.id;
/** What a person can choose from: the one that finds best first. */
export const EMBEDDING_MODELS: readonly EmbeddingModel[] = [GEMMA, E5];

export function embeddingModel(id: string): EmbeddingModel {
  const model = EMBEDDING_MODELS.find((one) => one.id === id);
  if (model === undefined) throw new Error(`the embedding model ${id} is unknown`);
  return model;
}

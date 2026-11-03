/**
 * The embedding processor — ADR-0018 decision 9, ADR-0004 (no silent network use).
 *
 * `createTransformersEmbedder` implements the library's `EmbeddingProvider` port with
 * `@huggingface/transformers` and a model of the e5 family (`passage: ` / `query: ` prefixes, mean pooling,
 * L2 normalisation). The runtime is NOT a dependency of this package: it is imported on first use, and when it
 * is missing `availability()` says so and the retrieval service answers lexically. The model is read from
 * `cacheDir` only (`local_files_only`) unless `allowDownload` is true, so a library's text never triggers a
 * download by itself; a model that is not cached is a clear error naming it.
 */

import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { type EmbeddingProvider, normalize } from "@kinquiria/library";

export const DEFAULT_EMBEDDING_MODEL = "Xenova/multilingual-e5-small";

/** Dimensions of the models this processor knows; another model must pass `dimension`. */
const KNOWN_DIMENSIONS: Readonly<Record<string, number>> = {
  "Xenova/multilingual-e5-small": 384,
  "Xenova/multilingual-e5-base": 768,
  "Xenova/multilingual-e5-large": 1024,
};

/** The vector width of a model this processor knows, or undefined. */
export const embeddingDimension = (model: string): number | undefined => KNOWN_DIMENSIONS[model];

/** What this file needs of `@huggingface/transformers`; a test passes a fake. */
export interface TransformersModule {
  readonly env: {
    cacheDir?: string;
    allowRemoteModels?: boolean;
    allowLocalModels?: boolean;
  };
  pipeline(
    task: "feature-extraction",
    model: string,
    options: Record<string, unknown>,
  ): Promise<FeaturePipeline>;
}

export type FeaturePipeline = (
  texts: string[],
  options: Record<string, unknown>,
) => Promise<{ readonly data: ArrayLike<number>; readonly dims: readonly number[] }>;

export type EmbedderAvailability =
  | { readonly available: true }
  | { readonly available: false; readonly reason: string };

export interface TransformersEmbedderOptions {
  /** Where models are cached: `<cacheDir>/<model id>/...`. */
  readonly cacheDir: string;
  readonly model?: string;
  /** Default false: nothing is fetched; a model that is not in `cacheDir` is an error. */
  readonly allowDownload?: boolean;
  /** Default true: the 8-bit quantised weights (`dtype: q8`); false asks for fp32. */
  readonly quantized?: boolean;
  /** Dimension of the model's vectors; required for a model not in the known list. */
  readonly dimension?: number;
  /** Texts per pipeline call. Default 16. */
  readonly batchSize?: number;
  /** Longest input in tokens. Default 512. */
  readonly maxLength?: number;
  /**
   * Threads the model may use. Default: half of the cores (at least one), so embedding a library in the background
   * leaves the computer usable for the person; 2,351 passages took about 8 minutes with every core busy.
   */
  readonly threads?: number;
  /** Test seam: how the runtime is found. Default `await import('@huggingface/transformers')`. */
  readonly load?: () => Promise<TransformersModule>;
}

export interface TransformersEmbedder extends EmbeddingProvider {
  /** Whether the runtime loads and the model can be read; never throws, never downloads. */
  availability(): Promise<EmbedderAvailability>;
}

/** Half of the cores, at least one: what the model may use when nothing says otherwise. */
export const defaultEmbeddingThreads = (): number =>
  Math.max(1, Math.floor(availableParallelism() / 2));

export const defaultLoad = async (): Promise<TransformersModule> => {
  // A variable specifier: the runtime is optional and may be absent.
  const name = "@huggingface/transformers";
  return (await import(name)) as TransformersModule;
};

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The quantised weights the processor reads (`dtype: q8`) next to the model's config. */
const WEIGHTS = join("onnx", "model_quantized.onnx");

/** Whether the model's files are in `cacheDir`: a cheap look at the disk, no runtime loaded, no network. */
export const isEmbeddingModelInstalled = (
  cacheDir: string,
  model: string = DEFAULT_EMBEDDING_MODEL,
): boolean =>
  existsSync(join(cacheDir, model, "config.json")) && existsSync(join(cacheDir, model, WEIGHTS));

export function createTransformersEmbedder(
  options: TransformersEmbedderOptions,
): TransformersEmbedder {
  const model = options.model ?? DEFAULT_EMBEDDING_MODEL;
  const dimension = options.dimension ?? KNOWN_DIMENSIONS[model];
  if (dimension === undefined) {
    throw new Error(`the dimension of embedding model ${model} is unknown: pass dimension`);
  }
  const allowDownload = options.allowDownload === true;
  const batchSize = Math.max(1, options.batchSize ?? 16);
  const load = options.load ?? defaultLoad;
  const threads = Math.max(1, Math.floor(options.threads ?? defaultEmbeddingThreads()));

  const missingModel = (): string | undefined =>
    allowDownload || existsSync(join(options.cacheDir, model, "config.json"))
      ? undefined
      : `embedding model ${model} is not cached in ${options.cacheDir} and download is not allowed`;

  let runtime: Promise<FeaturePipeline> | undefined;
  const pipelineOf = (): Promise<FeaturePipeline> => {
    if (runtime !== undefined) return runtime;
    const started = (async () => {
      const absent = missingModel();
      if (absent !== undefined) throw new Error(absent);
      let transformers: TransformersModule;
      try {
        transformers = await load();
      } catch (error) {
        throw new Error(`@huggingface/transformers is not available: ${errorText(error)}`);
      }
      transformers.env.cacheDir = options.cacheDir;
      transformers.env.allowRemoteModels = allowDownload;
      transformers.env.allowLocalModels = true;
      try {
        return await transformers.pipeline("feature-extraction", model, {
          dtype: options.quantized === false ? "fp32" : "q8",
          local_files_only: !allowDownload,
          session_options: { intraOpNumThreads: threads },
        });
      } catch (error) {
        throw new Error(`embedding model ${model} could not be loaded: ${errorText(error)}`);
      }
    })();
    // A failed start is not remembered: the model may be provisioned between two calls.
    started.catch(() => {
      if (runtime === started) runtime = undefined;
    });
    runtime = started;
    return started;
  };

  const embed = async (prefix: string, texts: string[]): Promise<Float32Array[]> => {
    const extract = await pipelineOf();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const result = await extract(
        batch.map((text) => prefix + text),
        {
          pooling: "mean",
          normalize: true,
          truncation: true,
          max_length: options.maxLength ?? 512,
        },
      );
      const [rows, width] = result.dims;
      if (rows !== batch.length || width !== dimension) {
        throw new Error(
          `embedding model ${model} returned ${rows}x${width}, expected ${batch.length}x${dimension}`,
        );
      }
      for (let row = 0; row < batch.length; row++) {
        const vector = new Float32Array(dimension);
        for (let k = 0; k < dimension; k++) vector[k] = Number(result.data[row * dimension + k]);
        out.push(normalize(vector));
      }
    }
    return out;
  };

  return {
    id: `transformers.js:${model}${options.quantized === false ? ":fp32" : ":q8"}`,
    model,
    dimension,
    embedPassages: (texts) => embed("passage: ", texts),
    embedQueries: (texts) => embed("query: ", texts),
    async availability() {
      const absent = missingModel();
      if (absent !== undefined) return { available: false, reason: absent };
      try {
        await pipelineOf();
        return { available: true };
      } catch (error) {
        return { available: false, reason: errorText(error) };
      }
    },
  };
}

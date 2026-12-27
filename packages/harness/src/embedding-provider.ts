/**
 * The embedding processor — ADR-0018 decision 9, ADR-0004 (no silent network use).
 *
 * `createTransformersEmbedder` implements the library's `EmbeddingProvider` port with
 * `@huggingface/transformers` and one of the models of `embedding-models.ts`. The runtime is NOT a dependency of this package: it is imported on first use, and when it
 * is missing `availability()` says so and the retrieval service answers lexically. The model is read from
 * `cacheDir` only (`local_files_only`) unless `allowDownload` is true, so a library's text never triggers a
 * download by itself; a model that is not cached is a clear error naming it.
 */

import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { type EmbeddingProvider, normalize } from "@kinquiria/library";
import {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_MODELS,
  type EmbeddingModel,
  embeddingModel,
} from "./embedding-models.js";

type Numbers = { readonly data: ArrayLike<number>; readonly dims: readonly number[] };

/** What this file needs of `@huggingface/transformers`; a test passes a fake. */
export interface TransformersModule {
  readonly env: {
    cacheDir?: string;
    allowRemoteModels?: boolean;
    allowLocalModels?: boolean;
  };
  readonly AutoTokenizer: {
    from_pretrained(
      model: string,
      options: Record<string, unknown>,
    ): Promise<(texts: string[], options: Record<string, unknown>) => { attention_mask: unknown }>;
  };
  readonly AutoModel: {
    from_pretrained(
      model: string,
      options: Record<string, unknown>,
    ): Promise<
      ((
        inputs: unknown,
      ) => Promise<{ sentence_embedding?: Numbers; last_hidden_state?: Numbers }>) & {
        dispose?(): unknown;
      }
    >;
  };
  mean_pooling(hidden: Numbers, mask: unknown): Numbers;
}

/** A model that is loaded: one row of numbers a text, not yet of unit length. */
export interface Encoder {
  encode(texts: readonly string[]): Promise<Numbers>;
  dispose(): Promise<void>;
}

/** Load a model from `transformers.env.cacheDir`, or fetch it there when `options` lets it. */
export async function loadEncoder(
  transformers: TransformersModule,
  { id, dtype, whole }: EmbeddingModel,
  options: Record<string, unknown>,
): Promise<Encoder> {
  const tokenize = await transformers.AutoTokenizer.from_pretrained(id, options);
  const run = await transformers.AutoModel.from_pretrained(id, { ...options, dtype });
  return {
    async encode(texts) {
      const inputs = tokenize([...texts], {
        padding: true,
        truncation: true,
        max_length: MAX_TOKENS,
      });
      const { sentence_embedding, last_hidden_state } = await run(inputs);
      const found = whole
        ? sentence_embedding
        : last_hidden_state && transformers.mean_pooling(last_hidden_state, inputs.attention_mask);
      if (found === undefined) throw new Error(`the embedding model ${id} gave no vectors`);
      return found;
    },
    async dispose() {
      await run.dispose?.();
    },
  };
}
/** The longest text that is read of a passage; one of 1,200 characters is well under it. */
const MAX_TOKENS = 512;

export type EmbedderAvailability =
  { readonly available: true } | { readonly available: false; readonly reason: string };

export interface TransformersEmbedderOptions {
  /** Where models are cached: `<cacheDir>/<model id>/...`. */
  readonly cacheDir: string;
  readonly model?: string;
  /** Default false: nothing is fetched; a model that is not in `cacheDir` is an error. */
  readonly allowDownload?: boolean;
  /**
   * Threads the model may use. Default: half of the cores (at least one), so embedding a library in the background
   * leaves the computer usable for the person.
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

/** Whether the model's files are in `cacheDir`: a cheap look at the disk, no runtime loaded, no network. */
export const isEmbeddingModelInstalled = (
  cacheDir: string,
  model: string = DEFAULT_EMBEDDING_MODEL,
): boolean =>
  ["config.json", ...embeddingModel(model).weights].every((file) =>
    existsSync(join(cacheDir, model, file)),
  );

/** The model to search with: the best of those that are on this computer, or the default one when none is. */
export const installedEmbeddingModel = (cacheDir: string): string =>
  EMBEDDING_MODELS.find(({ id }) => isEmbeddingModelInstalled(cacheDir, id))?.id ??
  DEFAULT_EMBEDDING_MODEL;

export function createTransformersEmbedder(
  options: TransformersEmbedderOptions,
): TransformersEmbedder {
  const about = embeddingModel(options.model ?? DEFAULT_EMBEDDING_MODEL);
  const { id: model, dimension } = about;
  const allowDownload = options.allowDownload === true;
  const load = options.load ?? defaultLoad;
  const threads = Math.max(1, Math.floor(options.threads ?? defaultEmbeddingThreads()));

  const missingModel = (): string | undefined =>
    allowDownload || existsSync(join(options.cacheDir, model, "config.json"))
      ? undefined
      : `embedding model ${model} is not cached in ${options.cacheDir} and download is not allowed`;

  let runtime: Promise<Encoder> | undefined;
  const encoderOf = (): Promise<Encoder> => {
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
        return await loadEncoder(transformers, about, {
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

  const embed = async (texts: readonly string[]): Promise<Float32Array[]> => {
    const encoder = await encoderOf();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += about.batch) {
      const batch = texts.slice(i, i + about.batch);
      const { data, dims } = await encoder.encode(batch);
      const [rows, width] = dims;
      if (rows !== batch.length || width !== dimension) {
        throw new Error(
          `embedding model ${model} returned ${rows}x${width}, expected ${batch.length}x${dimension}`,
        );
      }
      for (let row = 0; row < batch.length; row++)
        out.push(
          normalize(
            Float32Array.from({ length: dimension }, (_, k) => Number(data[row * dimension + k])),
          ),
        );
    }
    return out;
  };

  return {
    id: `transformers.js:${model}:${about.dtype}`,
    model,
    dimension,
    embedPassages: (texts, titles) =>
      embed(texts.map((text, at) => about.passage(text, titles?.[at]))),
    embedQueries: (texts) => embed(texts.map(about.query)),
    async availability() {
      const absent = missingModel();
      if (absent !== undefined) return { available: false, reason: absent };
      try {
        await encoderOf();
        return { available: true };
      } catch (error) {
        return { available: false, reason: errorText(error) };
      }
    },
  };
}

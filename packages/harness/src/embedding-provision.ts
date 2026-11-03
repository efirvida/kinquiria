/**
 * Putting the embedding model on this machine — only when asked to (ADR-0004: no silent network use).
 *
 * `provisionEmbeddingModel` does what `scripts/provision-embeddings.mjs` does: it downloads the model into
 * `<app home>/models/embeddings`, then verifies it from the files alone with the network closed, as the app will
 * read it. It refuses unless `allowDownload` is true, reports progress and stops on an `AbortSignal`.
 */

import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appDataHome } from "./app-folders.js";
import {
  DEFAULT_EMBEDDING_MODEL,
  defaultLoad,
  type EmbedderAvailability,
  embeddingDimension,
  errorText,
  type FeaturePipeline,
  isEmbeddingModelInstalled,
  type TransformersModule,
} from "./embedding-provider.js";
import { APP_EMBEDDINGS_SUBDIRECTORY, EMBEDDINGS_DIR_ENV } from "./retrieval-service.js";

const LICENCE = "MIT";

/** Where a model is put: `<home>/models/embeddings`, or the directory `KINQUIRIA_EMBEDDINGS_DIR` names. */
export function embeddingModelDirectory(
  env: NodeJS.ProcessEnv = process.env,
  home?: string,
): string {
  const explicit = home === undefined ? env[EMBEDDINGS_DIR_ENV] : undefined;
  if (explicit !== undefined && explicit !== "") return explicit;
  return join(home ?? appDataHome(env), APP_EMBEDDINGS_SUBDIRECTORY);
}

/** Whether the runtime loads. Cheap after the first call; a failure is not remembered. */
export async function embeddingRuntimeAvailable(
  load: () => Promise<TransformersModule> = defaultLoad,
): Promise<EmbedderAvailability> {
  try {
    await load();
    return { available: true };
  } catch (error) {
    return {
      available: false,
      reason: `@huggingface/transformers is not available: ${errorText(error)}`,
    };
  }
}

export interface ProvisionProgress {
  readonly phase: "downloading" | "verifying";
  /** The file being fetched, when the runtime says which. */
  readonly file?: string;
  readonly loaded?: number;
  readonly total?: number;
}

export interface ProvisionOptions {
  /** The app's data folder; default `appDataHome()` (`~/.kinquiria`). The model goes to `<home>/models/embeddings`. */
  readonly home?: string;
  /** Overrides the destination entirely. */
  readonly directory?: string;
  readonly model?: string;
  /** Nothing is fetched unless this is exactly true. */
  readonly allowDownload: boolean;
  readonly onProgress?: (progress: ProvisionProgress) => void;
  readonly signal?: AbortSignal;
  /** Test seam: how the runtime is found. */
  readonly load?: () => Promise<TransformersModule>;
  readonly env?: NodeJS.ProcessEnv;
}

export interface ProvisionReport {
  readonly model: string;
  readonly directory: string;
  readonly dimension: number;
  readonly bytes: number;
}

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });

class Cancelled extends Error {
  constructor() {
    super("the model download was cancelled");
    this.name = "AbortError";
  }
}

export async function provisionEmbeddingModel(options: ProvisionOptions): Promise<ProvisionReport> {
  if (options.allowDownload !== true)
    throw new Error(
      "downloading the embedding model needs allowDownload: true; nothing was fetched",
    );
  const model = options.model ?? DEFAULT_EMBEDDING_MODEL;
  const dimension = embeddingDimension(model);
  if (dimension === undefined)
    throw new Error(`the dimension of embedding model ${model} is unknown`);
  const directory =
    options.directory ?? embeddingModelDirectory(options.env ?? process.env, options.home);
  const signal = options.signal;
  const checkpoint = (): void => {
    if (signal?.aborted) throw new Cancelled();
  };
  checkpoint();

  let transformers: TransformersModule;
  try {
    transformers = await (options.load ?? defaultLoad)();
  } catch (error) {
    throw new Error(`@huggingface/transformers is not available: ${errorText(error)}`);
  }
  mkdirSync(directory, { recursive: true });
  transformers.env.cacheDir = directory;
  transformers.env.allowLocalModels = true;
  transformers.env.allowRemoteModels = true;

  // The runtime has no abort of its own: stopping inside its progress callback fails the file being read.
  const progress_callback = (event: {
    status?: string;
    file?: string;
    loaded?: number;
    total?: number;
  }): void => {
    checkpoint();
    if (event.status === "progress" || event.status === "download" || event.status === "initiate")
      options.onProgress?.({
        phase: "downloading",
        ...(event.file === undefined ? {} : { file: event.file }),
        ...(event.loaded === undefined ? {} : { loaded: event.loaded }),
        ...(event.total === undefined ? {} : { total: event.total }),
      });
  };
  const disposed = (extract: FeaturePipeline): void => {
    (extract as unknown as { dispose?: () => unknown }).dispose?.();
  };

  try {
    disposed(
      await transformers.pipeline("feature-extraction", model, { dtype: "q8", progress_callback }),
    );
    checkpoint();

    // Verify from the files alone: no network, as the app will read it.
    options.onProgress?.({ phase: "verifying" });
    transformers.env.allowRemoteModels = false;
    const extract = await transformers.pipeline("feature-extraction", model, {
      dtype: "q8",
      local_files_only: true,
    });
    const out = await extract(["query: finite volume schemes for conservation laws"], {
      pooling: "mean",
      normalize: true,
    });
    disposed(extract);
    const width = out.dims[out.dims.length - 1];
    if (width !== dimension)
      throw new Error(
        `the model embeds to ${width} dimensions, expected ${dimension}; it was left in ${directory}`,
      );
    if (!isEmbeddingModelInstalled(directory, model))
      throw new Error(`the model files are not complete in ${directory}`);
    const bytes = filesUnder(join(directory, model)).reduce(
      (sum, path) => sum + statSync(path).size,
      0,
    );
    writeFileSync(
      join(directory, model, "MODEL.json"),
      `${JSON.stringify(
        {
          model,
          licence: LICENCE,
          dtype: "q8",
          dimension,
          source: `https://huggingface.co/${model}`,
          bytes,
          provisionedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
    );
    return { model, directory, dimension, bytes };
  } catch (error) {
    if (signal?.aborted && !(error instanceof Cancelled)) throw new Cancelled();
    throw error;
  } finally {
    transformers.env.allowRemoteModels = false;
  }
}

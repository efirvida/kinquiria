import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createTransformersEmbedder,
  defaultEmbeddingThreads,
  type FeaturePipeline,
  type TransformersModule,
} from "./embedding-provider.js";

let cache: string;
beforeEach(() => {
  cache = mkdtempSync(join(tmpdir(), "embedder-"));
});
afterEach(() => rmSync(cache, { recursive: true, force: true }));

const MODEL = "Xenova/multilingual-e5-small";
const cached = () => {
  mkdirSync(join(cache, MODEL), { recursive: true });
  writeFileSync(join(cache, MODEL, "config.json"), "{}");
};

/** A fake runtime: records what it was given and answers 384-d vectors that are NOT normalised. */
function fake() {
  const seen: { texts: string[]; options: Record<string, unknown> }[] = [];
  const loaded: { model?: string; options?: Record<string, unknown> } = {};
  const module: TransformersModule = {
    env: {},
    async pipeline(_task, model, options) {
      loaded.model = model;
      loaded.options = options;
      const run: FeaturePipeline = async (texts, runOptions) => {
        seen.push({ texts, options: runOptions });
        const data = new Float32Array(texts.length * 384);
        texts.forEach((_text, row) => {
          data[row * 384 + (row % 384)] = 3;
        });
        return { data, dims: [texts.length, 384] };
      };
      return run;
    },
  };
  return { module, seen, loaded };
}

describe("createTransformersEmbedder", () => {
  it("prefixes passages and queries, requests mean pooling, normalises, and batches", async () => {
    cached();
    const { module, seen, loaded } = fake();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      batchSize: 2,
      load: async () => module,
    });
    assert.equal(embedder.model, MODEL);
    assert.equal(embedder.dimension, 384);
    const vectors = await embedder.embedPassages(["a", "b", "c"]);
    assert.equal(vectors.length, 3);
    assert.deepEqual(
      seen.map((call) => call.texts),
      [["passage: a", "passage: b"], ["passage: c"]],
    );
    assert.equal(seen[0]?.options.pooling, "mean");
    assert.equal(seen[0]?.options.normalize, true);
    for (const vector of vectors) {
      assert.equal(vector.length, 384);
      assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-6, "L2 normalised");
    }
    await embedder.embedQueries(["q"]);
    assert.deepEqual(seen.at(-1)?.texts, ["query: q"]);
    assert.equal(loaded.model, MODEL);
    assert.deepEqual(loaded.options, {
      dtype: "q8",
      local_files_only: true,
      session_options: { intraOpNumThreads: defaultEmbeddingThreads() },
    });
    assert.equal(module.env.allowRemoteModels, false);
    assert.equal(module.env.cacheDir, cache);
  });

  it("asks for fp32 when not quantised and allows remote models only when told to", async () => {
    const { module, loaded } = fake();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      quantized: false,
      allowDownload: true,
      threads: 3,
      load: async () => module,
    });
    assert.deepEqual(await embedder.availability(), { available: true });
    assert.deepEqual(loaded.options, {
      dtype: "fp32",
      local_files_only: false,
      session_options: { intraOpNumThreads: 3 },
    });
    assert.equal(module.env.allowRemoteModels, true);
  });

  it("caps the threads at half of the cores by default, never below one", async () => {
    cached();
    const { module, loaded } = fake();
    const embedder = createTransformersEmbedder({ cacheDir: cache, load: async () => module });
    await embedder.embedQueries(["q"]);
    const threads = (loaded.options?.session_options as { intraOpNumThreads: number } | undefined)
      ?.intraOpNumThreads;
    assert.ok(threads !== undefined);
    assert.ok(threads >= 1 && threads === defaultEmbeddingThreads());
    assert.ok(threads <= Math.max(1, availableParallelism() / 2));
  });

  it("reports an uncached model by name and never loads the runtime when download is not allowed", async () => {
    let loads = 0;
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      load: async () => {
        loads++;
        return fake().module;
      },
    });
    const state = await embedder.availability();
    assert.equal(state.available, false);
    assert.match(
      (state as { reason: string }).reason,
      /Xenova\/multilingual-e5-small is not cached/,
    );
    assert.match((state as { reason: string }).reason, /download is not allowed/);
    await assert.rejects(embedder.embedQueries(["x"]), /is not cached/);
    assert.equal(loads, 0);
  });

  it("is unavailable, with the reason, when the runtime is not installed, and recovers when it appears", async () => {
    cached();
    let installed = false;
    const { module } = fake();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      load: async () => {
        if (!installed) throw new Error("Cannot find package '@huggingface/transformers'");
        return module;
      },
    });
    const state = await embedder.availability();
    assert.equal(state.available, false);
    assert.match(
      (state as { reason: string }).reason,
      /@huggingface\/transformers is not available/,
    );
    installed = true;
    assert.deepEqual(await embedder.availability(), { available: true });
  });

  it("rejects a model of unknown dimension and an answer of the wrong shape", async () => {
    assert.throws(
      () => createTransformersEmbedder({ cacheDir: cache, model: "Other/model" }),
      /dimension of embedding model Other\/model is unknown/,
    );
    cached();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      load: async () => ({
        env: {},
        pipeline: async () => async () => ({ data: new Float32Array(10), dims: [1, 10] }),
      }),
    });
    await assert.rejects(embedder.embedQueries(["x"]), /returned 1x10, expected 1x384/);
  });
});

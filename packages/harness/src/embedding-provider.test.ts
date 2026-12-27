import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createTransformersEmbedder,
  defaultEmbeddingThreads,
  installedEmbeddingModel,
  type TransformersModule,
} from "./embedding-provider.js";

let cache: string;
beforeEach(() => {
  cache = mkdtempSync(join(tmpdir(), "embedder-"));
});
afterEach(() => rmSync(cache, { recursive: true, force: true }));

const MODEL = "onnx-community/embeddinggemma-300m-ONNX";
const OLDER = "Xenova/multilingual-e5-small";
const cached = (model = MODEL, weights: readonly string[] = []) => {
  mkdirSync(join(cache, model, "onnx"), { recursive: true });
  for (const file of ["config.json", ...weights]) writeFileSync(join(cache, model, file), "{}");
};

/** A fake runtime: records what it was given and answers vectors of `width` numbers that are NOT of unit length. */
function fake(width = 768) {
  const seen: string[][] = [];
  const loaded: { model?: string; options?: Record<string, unknown>; means: number } = { means: 0 };
  let texts: string[] = [];
  const numbers = () => {
    const data = new Float32Array(texts.length * width);
    texts.forEach((_text, row) => {
      data[row * width + (row % width)] = 3;
    });
    return { data, dims: [texts.length, width] };
  };
  const module: TransformersModule = {
    env: {},
    AutoTokenizer: {
      from_pretrained: async () => (given) => {
        seen.push(given);
        texts = given;
        return { attention_mask: [] };
      },
    },
    AutoModel: {
      async from_pretrained(model, options) {
        loaded.model = model;
        loaded.options = options;
        return async () =>
          model === MODEL
            ? { sentence_embedding: numbers() }
            : { last_hidden_state: { data: [], dims: [] } };
      },
    },
    mean_pooling() {
      loaded.means++;
      return numbers();
    },
  };
  return { module, seen, loaded };
}

describe("createTransformersEmbedder", () => {
  it("writes passages and questions as the model asks for them, one at a time, and gives unit vectors", async () => {
    cached();
    const { module, seen, loaded } = fake();
    const embedder = createTransformersEmbedder({ cacheDir: cache, load: async () => module });
    assert.equal(embedder.model, MODEL);
    assert.equal(embedder.dimension, 768);
    const vectors = await embedder.embedPassages(["a", "b"], ["A paper — 2 Methods"]);
    assert.deepEqual(seen, [["title: A paper — 2 Methods | text: a"], ["title: none | text: b"]]);
    for (const vector of vectors) {
      assert.equal(vector.length, 768);
      assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-6, "L2 normalised");
    }
    await embedder.embedQueries(["q"]);
    assert.deepEqual(seen.at(-1), ["task: search result | query: q"]);
    assert.equal(loaded.model, MODEL);
    assert.deepEqual(loaded.options, {
      dtype: "q4",
      local_files_only: true,
      session_options: { intraOpNumThreads: defaultEmbeddingThreads() },
    });
    assert.equal(loaded.means, 0);
    assert.equal(module.env.allowRemoteModels, false);
    assert.equal(module.env.cacheDir, cache);
  });

  it("reads the model before, for who has it, with the mean of its words and in batches", async () => {
    cached(OLDER);
    const { module, seen, loaded } = fake(384);
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      model: OLDER,
      load: async () => module,
    });
    assert.equal((await embedder.embedPassages(["a", "b"], ["T", "T"])).length, 2);
    assert.deepEqual(seen, [["passage: a", "passage: b"]]);
    assert.equal(loaded.options?.dtype, "q8");
    assert.equal(loaded.means, 1);
  });

  it("searches with the best model that is whole on the disk", () => {
    assert.equal(installedEmbeddingModel(cache), MODEL, "none yet: the one to install");
    cached(OLDER, ["onnx/model_quantized.onnx"]);
    assert.equal(installedEmbeddingModel(cache), OLDER);
    cached(MODEL, ["onnx/model_q4.onnx"]);
    assert.equal(installedEmbeddingModel(cache), OLDER, "half a download is no model");
    cached(MODEL, ["onnx/model_q4.onnx", "onnx/model_q4.onnx_data"]);
    assert.equal(installedEmbeddingModel(cache), MODEL);
  });

  it("allows remote models only when told to", async () => {
    const { module, loaded } = fake();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      allowDownload: true,
      threads: 3,
      load: async () => module,
    });
    assert.deepEqual(await embedder.availability(), { available: true });
    assert.deepEqual(loaded.options, {
      dtype: "q4",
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
    assert.match((state as { reason: string }).reason, /embeddinggemma-300m-ONNX is not cached/);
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

  it("rejects a model that it does not know and an answer of the wrong shape", async () => {
    assert.throws(
      () => createTransformersEmbedder({ cacheDir: cache, model: "Other/model" }),
      /embedding model Other\/model is unknown/,
    );
    cached();
    const embedder = createTransformersEmbedder({
      cacheDir: cache,
      load: async () => fake(10).module,
    });
    await assert.rejects(embedder.embedQueries(["x"]), /returned 1x10, expected 1x768/);
  });
});

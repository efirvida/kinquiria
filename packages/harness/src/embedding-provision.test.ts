import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DEFAULT_EMBEDDING_MODEL, isEmbeddingModelInstalled } from "./embedding-provider.js";
import type { TransformersModule } from "./embedding-provider.js";
import {
  embeddingModelDirectory,
  embeddingRuntimeAvailable,
  type ProvisionProgress,
  provisionEmbeddingModel,
} from "./embedding-provision.js";

/** A runtime that "downloads" two files when remote is allowed and embeds 384 numbers from local files. */
function fakeRuntime(log: string[], options: { width?: number } = {}): TransformersModule {
  const env: TransformersModule["env"] = {};
  return {
    env,
    async pipeline(_task, model, opts) {
      const dir = join(env.cacheDir as string, model);
      const callback = opts.progress_callback as ((e: unknown) => void) | undefined;
      if (opts.local_files_only !== true) {
        log.push(`remote:${env.allowRemoteModels}`);
        mkdirSync(join(dir, "onnx"), { recursive: true });
        callback?.({ status: "initiate", file: "config.json" });
        writeFileSync(join(dir, "config.json"), "{}");
        callback?.({ status: "progress", file: "onnx/model_quantized.onnx", loaded: 5, total: 10 });
        writeFileSync(join(dir, "onnx", "model_quantized.onnx"), "weights");
        callback?.({ status: "done", file: "onnx/model_quantized.onnx" });
      } else {
        log.push(`local:${env.allowRemoteModels}`);
        assert.ok(existsSync(join(dir, "config.json")));
      }
      return async (texts) => ({
        data: new Float32Array(texts.length * (options.width ?? 384)),
        dims: [texts.length, options.width ?? 384],
      });
    },
  };
}

describe("provisionEmbeddingModel", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "provision-"));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it("refuses without allowDownload: true and touches neither disk nor runtime", async () => {
    let loaded = false;
    const load = async () => {
      loaded = true;
      return fakeRuntime([]);
    };
    for (const allowDownload of [false, undefined, "yes"]) {
      await assert.rejects(
        provisionEmbeddingModel({ home, allowDownload: allowDownload as boolean, load }),
        /allowDownload: true/,
      );
    }
    assert.equal(loaded, false);
    assert.equal(existsSync(join(home, "models")), false);
  });

  it("downloads into <home>/models/embeddings, verifies with the network closed and writes MODEL.json", async () => {
    const log: string[] = [];
    const progress: ProvisionProgress[] = [];
    const report = await provisionEmbeddingModel({
      home,
      allowDownload: true,
      load: async () => fakeRuntime(log),
      onProgress: (p) => progress.push(p),
    });
    const directory = join(home, "models", "embeddings");
    assert.equal(report.directory, directory);
    assert.equal(report.dimension, 384);
    assert.deepEqual(log, ["remote:true", "local:false"]);
    assert.ok(isEmbeddingModelInstalled(directory));
    const manifest = JSON.parse(
      readFileSync(join(directory, DEFAULT_EMBEDDING_MODEL, "MODEL.json"), "utf8"),
    ) as { model: string; dimension: number; licence: string };
    assert.equal(manifest.model, DEFAULT_EMBEDDING_MODEL);
    assert.equal(manifest.dimension, 384);
    assert.equal(manifest.licence, "MIT");
    assert.ok(progress.some((p) => p.phase === "downloading" && p.loaded === 5 && p.total === 10));
    assert.equal(progress.at(-1)?.phase, "verifying");
  });

  it("stops when the signal aborts, mid-download, and says it was cancelled", async () => {
    const controller = new AbortController();
    const runtime = fakeRuntime([]);
    const inner = runtime.pipeline.bind(runtime);
    runtime.pipeline = async (task, model, opts) => {
      queueMicrotask(() => controller.abort());
      await Promise.resolve();
      return inner(task, model, opts);
    };
    await assert.rejects(
      provisionEmbeddingModel({
        home,
        allowDownload: true,
        signal: controller.signal,
        load: async () => runtime,
      }),
      /cancelled/,
    );
    assert.equal(isEmbeddingModelInstalled(join(home, "models", "embeddings")), false);
    await assert.rejects(
      provisionEmbeddingModel({
        home,
        allowDownload: true,
        signal: controller.signal,
        load: async () => runtime,
      }),
      /cancelled/,
    );
  });

  it("rejects a model that embeds to the wrong width and writes no manifest", async () => {
    await assert.rejects(
      provisionEmbeddingModel({
        home,
        allowDownload: true,
        load: async () => fakeRuntime([], { width: 8 }),
      }),
      /8 dimensions, expected 384/,
    );
    assert.equal(
      existsSync(join(home, "models", "embeddings", DEFAULT_EMBEDDING_MODEL, "MODEL.json")),
      false,
    );
  });

  it("names a missing runtime", async () => {
    const load = async (): Promise<TransformersModule> => {
      throw new Error("Cannot find package");
    };
    await assert.rejects(
      provisionEmbeddingModel({ home, allowDownload: true, load }),
      /@huggingface\/transformers is not available/,
    );
    assert.deepEqual((await embeddingRuntimeAvailable(load)).available, false);
    assert.deepEqual(await embeddingRuntimeAvailable(async () => fakeRuntime([])), {
      available: true,
    });
  });

  it("resolves the destination: the explicit directory env wins unless a home is given", () => {
    assert.equal(embeddingModelDirectory({ GENTLE_SCIENCE_EMBEDDINGS_DIR: "/m" }), "/m");
    assert.equal(
      embeddingModelDirectory({ GENTLE_SCIENCE_EMBEDDINGS_DIR: "/m" }, "/h"),
      join("/h", "models", "embeddings"),
    );
    assert.equal(
      embeddingModelDirectory({ GENTLE_SCIENCE_HOME: "/g" }),
      join("/g", "models", "embeddings"),
    );
  });
});

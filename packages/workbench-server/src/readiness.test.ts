import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_EMBEDDING_MODEL } from "@kinquiria/harness";
import { createCredentialsStore } from "./credentials.js";
import { probeReadiness } from "./readiness.js";

/** An empty computer: no program on the PATH, nothing in the folders. */
async function computer(
  run: (c: { root: string; bin: string; env: NodeJS.ProcessEnv }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "kq-ready-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  try {
    await run({ root, bin, env: { PATH: bin, HOME: root } });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const program = (path: string, text: string) => {
  writeFileSync(path, `#!/bin/sh\necho "${text}"\n`);
  chmodSync(path, 0o755);
};
const options = (root: string, env: NodeJS.ProcessEnv) => ({
  env,
  home: root,
  dataDir: join(root, "data"),
  configDir: join(root, "config"),
});

test("an empty computer reports nothing found, and the look writes and fetches nothing", async () => {
  await computer(async ({ root, env }) => {
    const found = await probeReadiness(options(root, env));
    assert.deepEqual(found.provider, { connected: [] });
    assert.equal(found.pixi.found, false);
    assert.equal(found.tex.found, false);
    assert.deepEqual(found.model, { name: DEFAULT_EMBEDDING_MODEL, installed: false });
    assert.equal(typeof found.sandbox.available, "boolean");
    // Read-only: no folder was created for the look.
    assert.deepEqual(readdirSync(root).sort(), ["bin"]);
  });
});

test("pixi and latexmk on the PATH are found with the version they state", async () => {
  await computer(async ({ root, bin, env }) => {
    program(join(bin, "pixi"), "pixi 0.99.1");
    program(join(bin, "latexmk"), "Latexmk, John Collins, version 4.86");
    const found = await probeReadiness(options(root, env));
    assert.equal(found.pixi.found, true);
    assert.equal(found.pixi.version, "0.99.1");
    assert.equal(found.pixi.path, join(bin, "pixi"));
    assert.equal(found.tex.found, true);
    assert.equal(found.tex.tool, "latexmk");
    assert.match(found.tex.version ?? "", /4\.86/);
    assert.equal(found.tex.managed, undefined);
  });
});

test("the Tectonic the application manages is found when nothing else is", async () => {
  await computer(async ({ root, env }) => {
    const kept = join(root, "data", "tools", "tectonic", "bin");
    mkdirSync(kept, { recursive: true });
    program(join(kept, "tectonic"), "Tectonic 0.15.0");
    const found = await probeReadiness(options(root, env));
    assert.equal(found.tex.found, true);
    assert.equal(found.tex.tool, "tectonic");
    assert.equal(found.tex.managed, true);
  });
});

test("the search model is installed when its files are on the computer", async () => {
  await computer(async ({ root, env }) => {
    const model = join(root, "data", "models", "embeddings", DEFAULT_EMBEDDING_MODEL);
    mkdirSync(join(model, "onnx"), { recursive: true });
    writeFileSync(join(model, "config.json"), "{}");
    writeFileSync(join(model, "onnx", "model_quantized.onnx"), "x");
    assert.equal((await probeReadiness(options(root, env))).model.installed, true);
  });
});

test("a connected provider is named with where its key is kept, never the key", async () => {
  await computer(async ({ root, env }) => {
    const config = join(root, "config");
    const keys = join(root, "keys");
    mkdirSync(config, { recursive: true });
    mkdirSync(keys, { mode: 0o700 });
    const withKeys = { ...env, KINQUIRIA_CREDENTIALS: join(keys, "credentials.json") };
    writeFileSync(
      join(config, "providers.json"),
      JSON.stringify({
        anthropic: { id: "anthropic", authMethod: "api_key", connected: true, models: [] },
      }),
    );
    const key = "sk-never-printed-0123456789abcdef";
    createCredentialsStore(withKeys.KINQUIRIA_CREDENTIALS, withKeys, () => ["anthropic"]).set(
      "provider:anthropic",
      { kind: "value", value: key },
    );
    const found = await probeReadiness(options(root, withKeys));
    assert.deepEqual(
      found.provider.connected.map((p) => p.keptIn),
      ["file"],
    );
    assert.ok((found.provider.connected[0]?.name ?? "").length > 0);
    assert.equal(JSON.stringify(found).includes(key), false);
  });
});

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_EMBEDDING_MODEL, EMBEDDING_MODELS } from "@kinquiria/harness";
import { createApplicationServer } from "./application.js";
import { createCredentialsStore } from "./credentials.js";
import { validateResult } from "./protocol.js";
import type { StartupReadiness } from "./readiness.js";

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
/** The look, as the application answers it with no project open. */
async function look(root: string, env: NodeJS.ProcessEnv): Promise<StartupReadiness> {
  const server = createApplicationServer({
    env,
    dataDir: join(root, "data"),
    configDir: join(root, "config"),
    environments: { env, home: root },
  });
  try {
    const answer = await server.handle({ id: "1", method: "startup.readiness", params: {} });
    assert.equal(answer.ok, true, JSON.stringify(answer));
    const { result } = answer as { result: StartupReadiness };
    assert.deepEqual(validateResult("startup.readiness", result), []);
    return result;
  } finally {
    await server.close();
  }
}

test("an empty computer reports nothing found, and the look writes and fetches nothing", async () => {
  await computer(async ({ root, env }) => {
    const found = await look(root, env);
    assert.deepEqual(found.provider, { connected: [] });
    assert.equal(found.pixi.found, false);
    assert.equal(found.tex.found, false);
    assert.deepEqual(found.model, {
      name: DEFAULT_EMBEDDING_MODEL,
      installed: false,
      host: "huggingface.co",
      choices: EMBEDDING_MODELS.map(({ id, bytes, licence, found, pace }) => ({
        id,
        bytes,
        licence,
        found,
        pace,
      })),
    });
    // What a download would fetch is said with nothing installed.
    assert.equal(found.pixi.release?.host, "github.com");
    assert.equal(found.tex.release?.host, "github.com");
    assert.equal(found.grammar.installed, false);
    assert.equal(found.grammar.release?.host, "github.com");
    assert.equal(typeof found.sandbox.available, "boolean");
    assert.equal(found.sandbox.problem === undefined, found.sandbox.available);
    // Read-only: no folder was created for the look.
    assert.deepEqual(readdirSync(root).sort(), ["bin"]);
  });
});

test("pixi and latexmk on the PATH are found with the version they state", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  await computer(async ({ root, bin, env }) => {
    program(join(bin, "pixi"), "pixi 0.99.1");
    program(join(bin, "latexmk"), "Latexmk, John Collins, version 4.86");
    const found = await look(root, env);
    assert.equal(found.pixi.found, true);
    assert.equal(found.pixi.version, "0.99.1");
    // The person's own copy, not the application's.
    assert.equal(found.pixi.managed, undefined);
    assert.equal(found.tex.found, true);
    assert.equal(found.tex.tool, "latexmk");
    assert.match(found.tex.version ?? "", /4\.86/);
    assert.equal(found.tex.managed, undefined);
  });
});

test("the Tectonic the application manages is found when nothing else is", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  await computer(async ({ root, env }) => {
    const kept = join(root, "data", "tools", "tectonic", "bin");
    mkdirSync(kept, { recursive: true });
    program(join(kept, "tectonic"), "Tectonic 0.15.0");
    const found = await look(root, env);
    assert.equal(found.tex.found, true);
    assert.equal(found.tex.tool, "tectonic");
    assert.equal(found.tex.managed, true);
  });
});

test("the pixi the application keeps is found as its own", {
  skip: process.platform === "win32" && "the stand-in program is a script of the shell",
}, async () => {
  await computer(async ({ root, env }) => {
    const kept = join(root, "data", "tools", "pixi", "bin");
    mkdirSync(kept, { recursive: true });
    program(join(kept, "pixi"), "pixi 0.39.0");
    const found = await look(root, env);
    assert.equal(found.pixi.version, "0.39.0");
    assert.equal(found.pixi.managed, true);
  });
});

test("the search model is installed when its files are on the computer", async () => {
  await computer(async ({ root, env }) => {
    const model = join(root, "data", "models", "embeddings", DEFAULT_EMBEDDING_MODEL);
    mkdirSync(join(model, "onnx"), { recursive: true });
    writeFileSync(join(model, "config.json"), "{}");
    writeFileSync(join(model, "onnx", "model_q4.onnx"), "x");
    assert.equal((await look(root, env)).model.installed, false, "half of the download");
    writeFileSync(join(model, "onnx", "model_q4.onnx_data"), "x");
    assert.equal((await look(root, env)).model.installed, true);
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
    const found = await look(root, withKeys);
    assert.deepEqual(
      found.provider.connected.map((p) => p.how),
      ["key"],
    );
    assert.ok((found.provider.connected[0]?.name ?? "").length > 0);
    assert.equal(JSON.stringify(found).includes(key), false);
  });
});

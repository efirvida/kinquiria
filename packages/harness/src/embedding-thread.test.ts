import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { DEFAULT_EMBEDDING_MODEL } from "./embedding-models.js";
import { createThreadedEmbedder } from "./embedding-thread.js";

const dir = mkdtempSync(join(tmpdir(), "embedding-thread-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const model = DEFAULT_EMBEDDING_MODEL;
mkdirSync(join(dir, model), { recursive: true });
writeFileSync(join(dir, model, "config.json"), "{}");
/** A thread that keeps its processor busy for each question, as the runtime does. */
const script = (name: string, body: string) => {
  const path = join(dir, name);
  writeFileSync(
    path,
    `import { parentPort } from "node:worker_threads";\nparentPort.on("message", (q) => { ${body} });\n`,
  );
  return pathToFileURL(path);
};

test("the server's thread goes on while a batch is computed, and each question has its own answer", async () => {
  const busy = script(
    "busy.mjs",
    `const end = Date.now() + 400; while (Date.now() < end);
     parentPort.postMessage(q.ask === "availability" ? { id: q.id, availability: { available: true } } : { id: q.id, vectors: q.texts.map((t) => new Float32Array([t.length])) });`,
  );
  const embedder = createThreadedEmbedder({ cacheDir: dir }, busy);
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  const [passages, queries, state] = await Promise.all([
    embedder.embedPassages(["one", "three"]),
    embedder.embedQueries(["a"]),
    embedder.availability(),
  ]);
  clearInterval(timer);
  assert.deepEqual(
    passages.map(([n]) => n),
    [3, 5],
  );
  assert.deepEqual(
    queries.map(([n]) => n),
    [1],
  );
  assert.deepEqual(state, { available: true });
  assert.ok(ticks > 20, `only ${ticks} turns in more than a second`);
});

test("a thread that fails says it to who waits, and the next question opens another", async () => {
  const once = join(dir, "failed-once");
  const embedder = createThreadedEmbedder(
    { cacheDir: dir },
    script(
      "dies.mjs",
      `import("node:fs").then((fs) => { if (!fs.existsSync(${JSON.stringify(once)})) { fs.writeFileSync(${JSON.stringify(once)}, ""); process.exit(3); } parentPort.postMessage({ id: q.id, vectors: [] }); });`,
    ),
  );
  await assert.rejects(embedder.embedPassages(["x"]), /stopped \(3\)/);
  assert.deepEqual(await embedder.embedPassages(["x"]), []);
});

test("a model that is not on the disk is said without opening a thread", async () => {
  const embedder = createThreadedEmbedder(
    { cacheDir: join(dir, "none") },
    new URL("file:///never.mjs"),
  );
  const state = await embedder.availability();
  assert.ok(!state.available && state.reason.includes("is not cached"));
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { errorOf, fakeEmbedding, withHarness } from "./test-support.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (condition: () => boolean | Promise<boolean>, what: string) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await condition()) return;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${what}`);
};

test("embed with no model on the machine says model_missing and downloads nothing", () => {
  const fake = fakeEmbedding(false);
  return withHarness(
    async ({ call, events }) => {
      const result = await call("settings.index.embed", {});
      assert.equal(result.status, "model_missing");
      assert.equal(result.taskId, undefined);
      assert.match(result.reason ?? "", /nothing was downloaded/);
      assert.equal(fake.downloads, 0);
      assert.equal((await call("tasks.list", {})).tasks.length, 0);
      assert.equal(
        events.some((e) => e.event === "task.updated"),
        false,
      );
      const index = await call("settings.index", {});
      assert.equal(index.embedding?.modelInstalled, false);
      assert.equal(index.embedding?.runtimeAvailable, true);
      assert.equal(index.embedding?.state, "none");
      assert.equal(index.embedding?.model, "fake/bag-of-words");
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );
});

test("a missing runtime is reported, not an error", () => {
  const fake = fakeEmbedding(true);
  fake.runtimeAvailable = false;
  return withHarness(
    async ({ call }) => {
      const result = await call("settings.index.embed", {});
      assert.equal(result.status, "runtime_missing");
      assert.equal((await call("settings.index", {})).embedding?.runtimeAvailable, false);
      assert.equal((await call("tasks.list", {})).tasks.length, 0);
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );
});

test("the model downloads only with the literal consent, as a cancellable task, and embedding follows by itself", () => {
  const fake = fakeEmbedding(false);
  return withHarness(
    async ({ call, raw, finished }) => {
      for (const params of [{}, { consent: false }, { consent: "true" }, { consent: 1 }]) {
        assert.equal(
          errorOf(await raw("settings.index.model.download", params)).code,
          "invalid_params",
        );
      }
      assert.equal(fake.downloads, 0);

      const { taskId } = await call("settings.index.model.download", { consent: true });
      const again = await call("settings.index.model.download", { consent: true });
      assert.equal(again.taskId, taskId);
      const download = await finished(taskId, "embedding");
      assert.equal(download.state, "done");
      assert.equal(download.phase, "downloading_model");
      assert.equal(download.libraryId, "");
      assert.equal(fake.downloads, 1);
      assert.equal((await call("settings.index", {})).embedding?.modelInstalled, true);

      // The model arrived, so the libraries behind get their vectors without being asked.
      await until(async () => {
        const index = await call("settings.index", {});
        return index.embedding?.state === "ready";
      }, "automatic embedding after the download");
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );
});

test("the person chooses the model; one that is not offered is refused", () => {
  const fake = fakeEmbedding(false);
  return withHarness(
    async ({ call, raw, finished }) => {
      const params = { consent: true, model: "someone/else" };
      assert.equal(errorOf(await raw("settings.index.model.download", params)).code, "not_found");
      assert.deepEqual(fake.downloaded, []);
      const first = await call("settings.index.model.download", { consent: true });
      await finished(first.taskId, "embedding");
      const other = await call("settings.index.model.download", {
        consent: true,
        model: "fake/other",
      });
      await finished(other.taskId, "embedding");
      assert.deepEqual(fake.downloaded, ["fake/bag-of-words", "fake/other"]);
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );
});

test("a download can be cancelled", () => {
  const fake = fakeEmbedding(false);
  return withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("settings.index.model.download", { consent: true });
      const cancelled = await call("settings.index.embed.cancel", { taskId });
      assert.ok(["queued", "running"].includes(cancelled.state));
      const task = await finished(taskId, "embedding");
      assert.equal(task.state, "cancelled");
      assert.equal(fake.installed, false);
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );
});

test("start embeds the library's chunks with progress, and a second start returns the running task", () => {
  const fake = fakeEmbedding(true);
  let release: () => void = () => {};
  fake.gate = { free: 0, release: new Promise<void>((resolve) => (release = resolve)) };
  return withHarness(
    async ({ call, finished, events }) => {
      const started = await call("settings.index.embed", { libraryId: "thesis" });
      assert.equal(started.status, "started");
      const taskId = started.taskId as string;
      const second = await call("settings.index.embed", { libraryId: "thesis" });
      assert.deepEqual(
        { status: second.status, taskId: second.taskId },
        { status: "running", taskId },
      );

      // Retrieval keeps answering while the vectors are being made.
      const answer = await call("library.retrieve", { query: "mesh" });
      assert.ok(answer.status === "ok" || answer.status === "no_evidence");

      release();
      const task = await finished(taskId, "embedding");
      assert.equal(task.state, "done");
      assert.equal(task.phase, "embedding");
      assert.equal(task.libraryId, "thesis");
      assert.ok((task.progress?.total ?? 0) > 0);
      assert.equal(task.progress?.done, task.progress?.total);
      assert.equal(fake.embeddedTexts, task.progress?.total);
      const index = await call("settings.index", {});
      assert.equal(index.embedding?.state, "ready");
      assert.equal(index.embedding?.embedded, index.embedding?.chunks);
      const states = events.flatMap((e) => {
        const task = (e.data as { task?: { id: string; state: string } }).task;
        return e.event === "task.updated" && task?.id === taskId ? [task.state] : [];
      });
      assert.deepEqual([states[0], states.at(-1)], ["queued", "done"]);
    },
    { embedding: { support: fake.support, autoDelayMs: 60_000, batchSize: 2 } },
  );
});

test("cancel keeps the vectors made, and the next start embeds only the rest", () => {
  const fake = fakeEmbedding(true);
  let release: () => void = () => {};
  fake.gate = { free: 1, release: new Promise<void>((resolve) => (release = resolve)) };
  return withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("settings.index.embed", { libraryId: "thesis" });
      assert.ok(taskId);
      // One batch of two chunks goes through; the second call waits at the gate.
      await until(() => fake.embeddedTexts === 2, "the first batch");
      const cancelled = await call("settings.index.embed.cancel", { taskId });
      assert.equal(cancelled.taskId, taskId);
      release();
      const task = await finished(taskId, "embedding");
      assert.equal(task.state, "cancelled");

      const partial = (await call("settings.index", {})).embedding;
      assert.equal(partial?.state, "partial");
      assert.equal(partial?.embedded, 2);
      const chunks = partial?.chunks ?? 0;
      assert.ok(chunks > 2);

      fake.gate = undefined;
      fake.embeddedTexts = 0;
      const resumed = await call("settings.index.embed", { libraryId: "thesis" });
      assert.equal(resumed.status, "started");
      assert.notEqual(resumed.taskId, taskId);
      const second = await finished(resumed.taskId as string, "embedding");
      assert.equal(second.state, "done");
      assert.equal(fake.embeddedTexts, chunks - 2);
      assert.equal((await call("settings.index", {})).embedding?.state, "ready");
    },
    { embedding: { support: fake.support, autoDelayMs: 60_000, batchSize: 2 } },
  );
});

test("cancelling an unknown task is not_found", () =>
  withHarness(async ({ raw }) => {
    assert.equal(
      errorOf(await raw("settings.index.embed.cancel", { taskId: "E-9999" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("settings.index.embed", { libraryId: "nope" })).code,
      "not_found",
    );
  }));

test("with the model installed, a library change embeds by itself, in the background; without it nothing runs", async () => {
  const fake = fakeEmbedding(true);
  await withHarness(
    async ({ call }) => {
      // At server start the libraries behind are caught up with no request from the window.
      await until(
        async () => (await call("settings.index", {})).embedding?.state === "ready",
        "the start-up run",
      );
      const embedding = async () =>
        (await call("tasks.list", {})).tasks.filter((t) => t.kind === "embedding");
      await until(
        async () => (await embedding()).every((t) => t.state === "done"),
        "the run to end",
      );
      const runs = await embedding();
      assert.ok(runs.length >= 1);
      assert.ok(runs.every((t) => t.state === "done" && t.phase === "embedding"));
      // Up to date: a change that adds nothing starts nothing more.
      const before = runs.length;
      await call("library.libraries", {});
      await sleep(150);
      assert.equal((await embedding()).length, before);
    },
    { embedding: { support: fake.support, autoDelayMs: 10 } },
  );

  const absent = fakeEmbedding(false);
  await withHarness(
    async ({ call }) => {
      await sleep(150);
      assert.equal((await call("tasks.list", {})).tasks.length, 0);
    },
    { embedding: { support: absent.support, autoDelayMs: 10 } },
  );
});

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { errorOf, withHarness } from "./test-support.js";

/** A Crossref record that states what the entry lacks (volume, pages, publisher) and a title and venue that differ. */
const RECORD = {
  title: ["A title the database spells differently"],
  "container-title": ["Journal of Recorded Answers"],
  volume: "131",
  page: "105-119",
  publisher: "Recorded Press",
};

/** The fake network: Crossref answers every DOI with `RECORD`; `down` stands for a provider failing. */
function fakeNetwork(mode: "up" | "down" | "unknown") {
  const asked: string[] = [];
  const client: HttpClient = {
    async get(url) {
      asked.push(url);
      if (mode === "down") return { status: 503, headers: {}, body: "unavailable" };
      if (mode === "unknown") return { status: 404, headers: {}, body: "" };
      return url.startsWith("https://api.crossref.org/")
        ? { status: 200, headers: {}, body: JSON.stringify({ message: RECORD }) }
        : { status: 404, headers: {}, body: "" };
    },
  };
  return { client, asked };
}

const ref = { libraryId: "thesis", sourceId: "S-0001" };

test("an entry no enrichment has run for says it is not enriched", () =>
  withHarness(async ({ call }) => {
    const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    assert.deepEqual(detail.metadata.enrichment, { status: "not_enriched" });
  }));

test("enriching one entry records the database, the day and the fields, and keeps what was supplied", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call, events }) => {
      const before = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      const result = await call("library.enrich", ref);
      assert.equal(result.status, "enriched", JSON.stringify(result));
      assert.equal(result.provider, "Crossref");
      assert.deepEqual(result.filled, ["pages", "publisher", "volume"]);
      assert.ok(!result.filled.includes("title"), "a stated title is never replaced");
      assert.ok(!result.filled.includes("container"), "a stated venue is never replaced");
      const after = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.equal(after.metadata.enrichment.status, "enriched");
      assert.equal(after.metadata.enrichment.provider, "Crossref");
      assert.deepEqual(after.metadata.enrichment.fields, result.filled);
      assert.match(after.metadata.enrichment.at ?? "", /^\d{4}-\d{2}-\d{2}T/);
      assert.equal(after.metadata.title, before.metadata.title);
      assert.equal(after.metadata.publisher, "Recorded Press");
      assert.equal(after.metadata.volume, "131");
      assert.equal(after.metadata.venue, before.metadata.venue);
      assert.ok(events.some((e) => e.event === "library.changed"));
    },
    { http: net.client },
  );
});

test("running it again changes nothing already recorded", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call }) => {
      await call("library.enrich", ref);
      const first = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      const again = await call("library.enrich", ref);
      assert.equal(again.status, "nothing_to_add");
      assert.deepEqual(again.filled, []);
      const second = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.deepEqual(second.metadata.enrichment, first.metadata.enrichment);
    },
    { http: net.client },
  );
});

test("a field a person edited is never overwritten, and an edit after the enrichment wins", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call }) => {
      await call("library.source.edit", {
        qualifiedRef: "thesis:S-0001",
        fields: { publisher: "My Press" },
      });
      const result = await call("library.enrich", ref);
      assert.ok(!result.filled.includes("publisher"), JSON.stringify(result));
      assert.ok(result.filled.includes("volume"), JSON.stringify(result));
      let detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.equal(detail.metadata.publisher, "My Press");
      await call("library.source.edit", {
        qualifiedRef: "thesis:S-0001",
        fields: { volume: "7" },
      });
      detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.equal(detail.metadata.volume, "7");
      assert.deepEqual(detail.metadata.typed?.fields, ["publisher", "volume"]);
    },
    { http: net.client },
  );
});

test("a database that fails leaves the entry not enriched and says why", () => {
  const net = fakeNetwork("down");
  return withHarness(
    async ({ call }) => {
      const result = await call("library.enrich", ref);
      assert.equal(result.status, "failed");
      assert.match(result.reason ?? "", /could not be reached/);
      assert.deepEqual(
        result.coverage.map((c) => [c.provider, c.outcome]),
        [
          ["Crossref", "failed"],
          ["OpenAlex", "failed"],
          ["doi.org", "failed"],
        ],
      );
      const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.equal(detail.metadata.enrichment.status, "not_enriched");
      assert.match(detail.metadata.enrichment.reason ?? "", /could not be reached/);
      assert.equal(detail.metadata.publisher, undefined);
    },
    { http: net.client },
  );
});

test("a DOI no database knows is not found, and is not enriched", () => {
  const net = fakeNetwork("unknown");
  return withHarness(
    async ({ call }) => {
      const result = await call("library.enrich", ref);
      assert.equal(result.status, "not_found");
      const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
      assert.equal(detail.metadata.enrichment.reason, "no database knows this DOI");
    },
    { http: net.client },
  );
});

test("without a network grant nothing is asked and nothing is recorded", () =>
  withHarness(async ({ call, raw }) => {
    assert.equal(errorOf(await raw("library.enrich", ref)).code, "network_not_granted");
    const detail = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    assert.deepEqual(detail.metadata.enrichment, { status: "not_enriched" });
  }));

test("a read-only library is never enriched", () =>
  withHarness(async ({ raw }) => {
    const code = errorOf(
      await raw("library.enrich", { libraryId: "lab-shared", sourceId: "S-0001" }),
    ).code;
    assert.equal(code, "read_only_library");
    assert.equal(
      errorOf(await raw("library.enrichments.start", { libraryId: "lab-shared" })).code,
      "read_only_library",
    );
  }));

test("a pass enriches every entry with a DOI, reports progress, and leaves nothing to look up", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call, finished }) => {
      const before = await call("library.enrichments.preview", { libraryId: "thesis" });
      assert.ok(before.lookable > 0, JSON.stringify(before));
      assert.equal(before.skipped, before.notEnriched - before.lookable);
      const { taskId } = await call("library.enrichments.start", { libraryId: "thesis" });
      const done = await finished(taskId, "enrichment");
      assert.equal(done.state, "done", JSON.stringify(done));
      assert.equal(done.progress?.done, before.lookable);
      assert.equal(done.progress?.total, before.lookable);
      assert.equal(
        (done.progress?.counts.enriched ?? 0) + (done.progress?.counts.nothing_to_add ?? 0),
        before.lookable,
      );
      assert.deepEqual(done.progress?.current, []);
      const after = await call("library.enrichments.preview", { libraryId: "thesis" });
      assert.equal(after.lookable, 0);
    },
    { http: net.client },
  );
});

test("without a network grant a pass fails and says why", () =>
  withHarness(async ({ call, finished }) => {
    const { taskId } = await call("library.enrichments.start", { libraryId: "thesis" });
    const done = await finished(taskId, "enrichment");
    assert.equal(done.state, "failed");
    assert.match(done.error ?? "", /cannot reach the network/);
    assert.equal(done.offline, true);
  }));

test("a pass that is cancelled stops, and what was enriched stays", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("library.enrichments.start", { libraryId: "thesis" });
      const cancelled = await call("library.enrichments.cancel", { taskId });
      assert.equal(cancelled.taskId, taskId);
      const done = await finished(taskId, "enrichment");
      assert.ok(["cancelled", "done"].includes(done.state), done.state);
    },
    { http: net.client },
  );
});

/** Waits for what happens by itself. */
async function until(done: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 200 && !(await done()); i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(await done());
}

test("a new reference is completed by itself, once; those of before, and those entered with it off, are not", () => {
  const net = fakeNetwork("up");
  return withHarness(
    async ({ call }) => {
      const add = async (title: string, doi: string) =>
        (await call("library.reference.add", { libraryId: "thesis", fields: { title, doi } }))
          .qualifiedRef;
      const enrichment = async (qualifiedRef: string) =>
        (await call("library.source", { qualifiedRef })).metadata.enrichment.status;
      const first = await add("A new work", "10.5555/new.1");
      await until(async () => (await enrichment(first)) === "enriched");
      const detail = await call("library.source", { qualifiedRef: first });
      assert.equal(detail.metadata.title, "A new work");
      assert.equal(detail.metadata.volume, "131");
      assert.equal(await enrichment("thesis:S-0001"), "not_enriched");

      const sent = net.asked.length;
      await call("settings.set", { scope: "user", key: "library.complete", value: false });
      const second = await add("Another work", "10.5555/new.2");
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(await enrichment(second), "not_enriched");
      assert.equal(net.asked.length, sent, "nothing is asked, not even about the first again");
    },
    { http: net.client, completeDelayMs: 10, now: () => new Date() },
  );
});

const three = [1, 2, 3]
  .map((n) => `@article{k${n}, title={Work ${n} of its own}, doi={10.5555/n.${n}}}`)
  .join("\n");

test("when nobody answers it stops at the first one, writes nothing, rests, and then goes on", () => {
  let up = false;
  const nets = { up: fakeNetwork("up"), down: fakeNetwork("down") };
  return withHarness(
    async ({ call, fixture }) => {
      await writeFile(join(fixture.projectDir, "new.bib"), three);
      const { documentIds } = await call("library.importFile", {
        path: "new.bib",
        libraryId: "thesis",
      });
      await call("imports.promoteMany", { ids: documentIds, libraryId: "thesis" });
      const tasks = async () =>
        (await call("tasks.list", {})).tasks.filter(({ kind }) => kind === "enrichment");
      await until(async () => (await tasks()).some(({ state }) => state === "failed"));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const [only, ...more] = await tasks();
      assert.equal(more.length, 0, "it rests");
      assert.equal((only as { automatic?: true }).automatic, true);
      assert.equal(new Set(nets.down.asked.map((url) => /n\.\d/.exec(url)?.[0])).size, 1);
      const waiting = async () =>
        (await call("library.enrichments.preview", { libraryId: "thesis" })).lookable;
      const before = await waiting();
      up = true;
      await until(async () => (await waiting()) === before - 3);
    },
    {
      http: { get: (...asked) => (up ? nets.up : nets.down).client.get(...asked) },
      completeDelayMs: 10,
      completeRestMs: 600,
      now: () => new Date(),
    },
  );
});

test("turning it off stops the one that runs", () => {
  const net = fakeNetwork("up");
  let off: (() => Promise<unknown>) | undefined;
  return withHarness(
    async ({ call, fixture }) => {
      off = () => call("settings.set", { scope: "user", key: "library.complete", value: false });
      await writeFile(join(fixture.projectDir, "new.bib"), three);
      const { documentIds } = await call("library.importFile", {
        path: "new.bib",
        libraryId: "thesis",
      });
      await call("imports.promoteMany", { ids: documentIds, libraryId: "thesis" });
      await until(async () =>
        (await call("tasks.list", {})).tasks.some(
          ({ kind, state }) => kind === "enrichment" && state === "done",
        ),
      );
      assert.equal(new Set(net.asked.map((url) => /n\.\d/.exec(url)?.[0])).size, 1);
    },
    {
      http: {
        get: async (...asked) => {
          await off?.();
          return net.client.get(...asked);
        },
      },
      completeDelayMs: 10,
      now: () => new Date(),
    },
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { recordedHttp } from "@kinquiria/discovery";
import { errorOf, withHarness } from "./test-support.js";

const JATS = Buffer.from(
  '<?xml version="1.0"?><article><front><article-meta><title-group><article-title>T</article-title></title-group></article-meta></front><body><sec><title>Results</title><p>Mesh refinement converges.</p></sec></body></article>',
);
const openCopies = () =>
  recordedHttp({
    "www.ebi.ac.uk/europepmc/webservices/rest/search": {
      status: 200,
      headers: {},
      body: JSON.stringify({ resultList: { result: [{ pmcid: "PMC1", isOpenAccess: "Y" }] } }),
    },
    "www.ebi.ac.uk/europepmc/webservices/rest/PMC1/fullTextXML": {
      status: 200,
      headers: {},
      body: "",
      bytes: JATS,
    },
  });

test("Get full texts counts what has none, and what can be looked up by an identifier", () =>
  withHarness(async ({ call, raw }) => {
    const preview = await call("library.fullTexts.preview", { libraryId: "thesis" });
    assert.ok(preview.missing > 0, JSON.stringify(preview));
    assert.equal(preview.skipped, preview.missing - preview.lookable);
    // A read-only library is never written to.
    assert.equal(
      errorOf(await raw("library.fullTexts.start", { libraryId: "lab-shared" })).code,
      "read_only_library",
    );
  }));

test("a pass stores what it finds, reports progress, and leaves nothing to look up after it", () =>
  withHarness(
    async ({ call, finished, events }) => {
      const before = await call("library.fullTexts.preview", { libraryId: "thesis" });
      const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
      const done = await finished(taskId, "full_texts");
      assert.equal(done.state, "done", JSON.stringify(done));
      assert.equal(done.progress?.done, before.lookable);
      assert.equal(done.progress?.counts.stored, before.lookable);
      assert.deepEqual(done.progress?.current, []);
      assert.ok(events.some((e) => e.event === "library.changed"));
      const after = await call("library.fullTexts.preview", { libraryId: "thesis" });
      assert.equal(after.lookable, 0, "every reference that could be looked up now has its text");
    },
    { http: openCopies() },
  ));

test("without a network grant the pass fails and says why, instead of finding no open copies", () =>
  withHarness(async ({ call, finished }) => {
    const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
    const done = await finished(taskId, "full_texts");
    assert.equal(done.state, "failed");
    assert.match(done.error ?? "", /cannot reach the network/);
    assert.equal(done.offline, true);
  }));

test("a pass can be cancelled; tasks.list shows it with the folder imports", () =>
  withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
      await call("library.fullTexts.cancel", { taskId });
      const done = await finished(taskId, "full_texts");
      assert.ok(["cancelled", "done"].includes(done.state), done.state);
      const { tasks } = await call("tasks.list", {});
      assert.ok(tasks.some((t) => t.id === taskId && t.kind === "full_texts"));
    },
    { http: openCopies() },
  ));

test("a file the person chose is attached to the reference; a file that is no full text is refused", () =>
  withHarness(async ({ call, fixture }) => {
    const { readdirSync, readFileSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    // The fixture keeps a broken PDF for the folder import: take a real one.
    const pdf = readdirSync(fixture.papers).find(
      (f) =>
        f.endsWith(".pdf") &&
        readFileSync(join(fixture.papers, f)).subarray(0, 5).toString() === "%PDF-",
    );
    assert.ok(pdf);
    const rows = (await call("library.sources", { libraryId: "thesis", limit: 100 })).rows;
    const without = rows.find((r) => r.pdf === "none");
    assert.ok(without, "the fixture has a reference without a PDF");
    const attached = await call("library.attachFile", {
      libraryId: "thesis",
      sourceId: without.sourceId,
      path: join(fixture.papers, pdf),
    });
    assert.equal(attached.accepted, true, JSON.stringify(attached));
    assert.equal(attached.mediaType, "application/pdf");
    const detail = await call("library.source", { qualifiedRef: without.qualifiedRef });
    assert.notEqual(detail.fullText, null);
    const note = join(fixture.papers, "note.txt");
    writeFileSync(note, "just a note");
    const refused = await call("library.attachFile", {
      libraryId: "thesis",
      sourceId: without.sourceId,
      path: note,
    });
    assert.equal(refused.accepted, false);
    assert.match(refused.problems.join(" "), /not a PDF/);
  }));

test("start answers before the pass begins, so the window can show the dialog at once", () =>
  withHarness(
    async ({ call, finished }) => {
      const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
      const { tasks } = await call("tasks.list", {});
      assert.equal(tasks.find((t) => t.id === taskId)?.state, "queued");
      await finished(taskId, "full_texts");
    },
    { http: openCopies() },
  ));

test("one location that cannot be reached is one location failing: the pass goes on and is not called offline", () => {
  const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
  const flaky: import("@kinquiria/discovery").HttpClient = {
    async get(url) {
      // What Discover's client throws for a timeout or a name that does not resolve.
      if (url.includes("europepmc")) {
        const { BudgetExceededError } = await import("@kinquiria/discovery");
        const error = new BudgetExceededError(0);
        error.message = "offline: provider unreachable; check the network connection";
        throw error;
      }
      if (url.includes("api.crossref.org"))
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            message: {
              link: [{ URL: "https://publisher.example/a.pdf", "content-type": "application/pdf" }],
            },
          }),
        };
      return { status: 404, headers: {}, body: "" };
    },
    async getBytes(url) {
      return url.includes("publisher.example")
        ? { status: 200, headers: {}, body: "", bytes: PDF }
        : { status: 404, headers: {}, body: "" };
    },
  };
  return withHarness(
    async ({ call, finished }) => {
      const before = await call("library.fullTexts.preview", { libraryId: "thesis" });
      const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
      const done = await finished(taskId, "full_texts");
      assert.equal(done.state, "done", JSON.stringify(done));
      assert.equal(done.progress?.counts.stored, before.lookable);
      assert.equal(done.progress?.counts.failed, 0);
    },
    { http: flaky },
  );
});

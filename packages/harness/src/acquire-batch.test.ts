import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { type HttpClient, recordedHttp } from "@kinquiria/discovery";
import {
  admitImport,
  attachFullText,
  hashText,
  type IngestedFields,
  loadCatalogState,
  loadLibraryState,
  recordAcquisition,
  storeAsset,
} from "@kinquiria/library";
import { outcomeOf } from "./acquire-batch.js";
import { planAcquisition, runAcquisition, SiteGate } from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const xml = Buffer.from(
  "<article><body><sec><title>Result</title><p>Mesh refinement works.</p></sec></body></article>",
);
let root: string;
const options = () => ({ workspace: root, libraryRoot: "." });
const context = (http: HttpClient = recordedHttp({})) => ({
  env: {},
  http,
  now: () => new Date(TS),
});
const recordings = () =>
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
      bytes: xml,
    },
  });
function snapshot() {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [path, readFileSync(path).toString("hex")];
    });
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "acquire-batch-"));
  const fields: IngestedFields[] = [
    { title: "Has text", doi: "10.1000/text" },
    { title: "No identifier", url: "https://example.org/work" },
    { title: "Arxiv", arxiv: "2401.00001" },
    { title: "PDF", doi: "10.1000/pdf", pdfUrl: "https://example.org/paper.pdf?token=private" },
    { title: "DOI", doi: "10.1000/doi" },
    { title: "Recent", doi: "10.1000/recent", openAccess: true },
    { title: "Stored", doi: "10.1000/stored" },
    { title: "Open", doi: "10.1000/open", openAccess: true },
  ];
  const entries = fields.map((fields, position) => {
    const raw = JSON.stringify(fields);
    return { fields, position, raw, rawHash: hashText(raw), problems: [] };
  });
  const admitted = await admitImport({
    root,
    importId: "I-0001",
    format: "provider-json",
    adapterVersion: "test.v1",
    payloadHash: hashText(JSON.stringify(fields)),
    entries,
    state: loadLibraryState(root),
    actor: { id: "test" },
    ts: TS,
  });
  assert.equal(admitted.accepted, true);
  for (const [sourceId, data, mediaType] of [
    ["S-0001", xml, "application/xml"],
    ["S-0007", Buffer.from("%PDF-1.4\nscan"), "application/pdf"],
  ] as const) {
    const stored = storeAsset(root, data);
    const attached = await attachFullText({
      root,
      sourceId,
      versionKind: "publication",
      acquired: {
        ...stored,
        mediaType,
        retrievedFrom: "https://example.org/fulltext",
        retrievedAt: TS,
      },
      actor: { id: "test" },
      ts: TS,
    });
    assert.equal(attached.accepted, true);
  }
  const recorded = await recordAcquisition({
    root,
    sourceId: "S-0006",
    status: "not_found",
    attempts: [],
    ts: TS,
    actor: { id: "test" },
  });
  assert.equal(recorded.accepted, true);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("plan is read-only, counts every category and orders evidence before arxiv before DOI", async () => {
  const before = snapshot();
  const plan = await planAcquisition(options(), context());
  assert.deepEqual(plan.counts, {
    has_text: 1,
    stored_no_text: 1,
    no_identifier: 1,
    recently_failed: 1,
    open_access_known: 2,
    arxiv: 1,
    doi_only: 0,
    doi_only_skipped: 1,
  });
  assert.deepEqual(
    plan.queue.map((item) => [item.sourceId, item.reason]),
    [
      ["S-0004", "open_access_known"],
      ["S-0008", "open_access_known"],
      ["S-0003", "arxiv"],
    ],
  );
  assert.equal(plan.estimatedRequestsMax, 18);
  assert.equal(plan.omitted, 0);
  const all = await planAcquisition({ ...options(), includeUnknown: true, limit: 2 }, context());
  assert.equal(all.counts.doi_only, 1);
  assert.equal(all.counts.doi_only_skipped, 0);
  assert.equal(all.omitted, 2);
  assert.equal(all.estimatedRequestsMax, 12);
  const subset = await planAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true },
    context(),
  );
  assert.deepEqual(
    subset.queue.map((item) => item.sourceId),
    ["S-0005"],
  );
  assert.deepEqual(snapshot(), before);
});

test("one shared budget stops mid-source, resumes the remaining queue and then does nothing", async () => {
  const args = { ...options(), sourceIds: ["S-0004", "S-0008"], requestBudget: 4, maxSources: 100 };
  const first = await runAcquisition(args, context(recordings()));
  assert.equal(first.attempted, 2);
  assert.equal(first.stored, 1);
  assert.equal(first.budgetExhausted, true);
  assert.equal(first.remainingQueue, 1);
  assert.deepEqual(
    first.results.map((r) => r.status),
    ["attached", "budget_exhausted"],
  );
  const second = await runAcquisition(args, context(recordings()));
  assert.equal(second.stored, 1);
  assert.equal(second.remainingQueue, 0);
  const third = await runAcquisition(args, context(recordings()));
  assert.equal(third.attempted, 0);
  assert.deepEqual(
    loadCatalogState(root).state.acquisitions.map((r) => r.status),
    ["not_found", "stored", "budget_exhausted", "stored"],
  );
});

test("success is not downloaded twice and results contain only safe summaries", async () => {
  const args = { ...options(), sourceIds: ["S-0004"], requestBudget: 10, maxSources: 1 };
  const ctx = {
    ...context(recordings()),
    env: { KINQUIRIA_MAILTO: "private-contact-sentinel" },
  };
  const first = await runAcquisition(args, ctx);
  assert.equal(first.stored, 1);
  assert.equal(first.results[0]?.textStatus, "extracted");
  assert.ok((first.results[0]?.attemptedLocations ?? 0) > 0);
  const serialized = JSON.stringify(first);
  for (const secret of ["?", "private-contact-sentinel", "Mesh refinement works.", "token="])
    assert.equal(serialized.includes(secret), false);
  const before = snapshot();
  const second = await runAcquisition(
    args,
    context({
      get: async () => {
        throw new Error("must not download twice");
      },
    }),
  );
  assert.equal(second.attempted, 0);
  assert.deepEqual(snapshot(), before);
});

test("recent failures cool down, old failures retry, and zero days retries immediately", async () => {
  const args = { ...options(), sourceIds: ["S-0006"], requestBudget: 20, maxSources: 1 };
  assert.equal((await runAcquisition(args, context())).attempted, 0);
  const old = { ...context(), now: () => new Date("2026-11-24T12:00:00.000Z") };
  const failed = await runAcquisition(args, old);
  assert.equal(failed.attempted, 1);
  assert.equal(failed.notFound, 1);
  assert.equal(failed.errors, 0);
  assert.equal((await runAcquisition(args, old)).attempted, 0);
  assert.equal((await runAcquisition({ ...args, retryAfterDays: 0 }, old)).attempted, 1);
});

test("maxSources and omitted entries remain resumable", async () => {
  const args = {
    ...options(),
    sourceIds: ["S-0004", "S-0008"],
    requestBudget: 20,
    maxSources: 1,
    limit: 1,
  };
  const first = await runAcquisition(args, context(recordings()));
  assert.equal(first.attempted, 1);
  assert.equal(first.remainingQueue, 1);
  assert.equal((await runAcquisition(args, context(recordings()))).stored, 1);
});

test("invalid bounds and unknown sources reject without changes", async () => {
  const before = snapshot();
  for (const patch of [
    { retryAfterDays: -1 },
    { retryAfterDays: 366 },
    { retryAfterDays: 0.5 },
    { limit: 0 },
    { limit: 1001 },
    { sourceIds: ["S-9999"] },
  ])
    await assert.rejects(planAcquisition({ ...options(), ...patch }, context()));
  for (const patch of [
    // A whole library is one pass from the app (ADR-0028); the agent's tool keeps its own bounds.
    { requestBudget: 0 },
    { requestBudget: 20_001 },
    { maxSources: 0 },
    { maxSources: 1001 },
    { concurrency: 0 },
    { concurrency: 9 },
  ])
    await assert.rejects(
      runAcquisition({ ...options(), requestBudget: 10, maxSources: 1, ...patch }, context()),
    );
  assert.deepEqual(snapshot(), before);
});

test("works run in parallel, their writes never collide, and progress is reported (ADR-0028)", async () => {
  const seen: { done: number; total: number; stored: number; current: number }[] = [];
  const result = await runAcquisition(
    { ...options(), includeUnknown: true, maxSources: 100, concurrency: 4 },
    {
      ...context(recordings()),
      onProgress: (p) =>
        seen.push({
          done: p.done,
          total: p.total,
          stored: p.counts.stored,
          current: p.current.length,
        }),
    },
  );
  assert.equal(result.attempted, 4, JSON.stringify(result));
  // The arXiv-only work has no recorded open copy; the three with a DOI get Europe PMC's text.
  assert.deepEqual(result.results.map((r) => [r.sourceId, r.outcome]).sort(), [
    ["S-0003", "no_open_copy"],
    ["S-0004", "stored"],
    ["S-0005", "stored"],
    ["S-0008", "stored"],
  ]);
  const ids = loadCatalogState(root).state.acquisitions.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, `acquisition ids are unique: ${ids.join(", ")}`);
  assert.ok(
    seen.some((p) => p.current > 1),
    "more than one work was looked up at once",
  );
  const last = seen.at(-1);
  assert.deepEqual(last, {
    done: result.attempted,
    total: result.attempted,
    stored: result.stored,
    current: 0,
  });
});

test("a work whose site shows a robot check comes back as open it yourself, with the address", async () => {
  const http = recordedHttp({
    "www.ebi.ac.uk/europepmc/webservices/rest/search": {
      status: 200,
      headers: {},
      body: JSON.stringify({ resultList: { result: [] } }),
    },
    "doi.org": {
      status: 403,
      headers: {},
      body: "<title>Just a moment...</title><script src='/cdn-cgi/challenge-platform/x'></script>",
    },
  });
  const result = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, maxSources: 1 },
    context(http),
  );
  assert.equal(result.results[0]?.outcome, "open_it_yourself");
  assert.equal(result.results[0]?.blocked?.url, "https://doi.org/10.1000/doi");
  assert.match(result.results[0]?.blocked?.reason ?? "", /anti-bot check/);
});

test("cancelling stops before the next work and says so", async () => {
  const controller = new AbortController();
  controller.abort();
  const result = await runAcquisition(
    { ...options(), includeUnknown: true, maxSources: 100 },
    { ...context(recordings()), signal: controller.signal },
  );
  assert.equal(result.attempted, 0);
  assert.equal(result.cancelled, true);
});

test("a work held up by a robot check goes on once the person passes it, through the browser session (ADR-0028)", async () => {
  const plain = recordedHttp({
    "www.ebi.ac.uk/europepmc/webservices/rest/search": {
      status: 200,
      headers: {},
      body: JSON.stringify({ resultList: { result: [] } }),
    },
    "doi.org": {
      status: 403,
      headers: {},
      body: "<title>Just a moment...</title><script src='/cdn-cgi/challenge-platform/x'></script>",
    },
  });
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
  const page = recordedHttp({
    "doi.org/10.1000/doi": {
      status: 200,
      headers: {},
      body: '<meta name="citation_pdf_url" content="https://doi.org/pdf/a.pdf">',
    },
    "doi.org/pdf": { status: 200, headers: {}, body: "", bytes: pdf },
  });
  // The browser meets the check too until the person passed it in the window.
  let passed = false;
  const check = { status: 403, headers: {}, body: "<title>Just a moment...</title>" };
  const browserHttp: typeof page = {
    get: (url, init) => (passed ? page.get(url, init) : Promise.resolve(check)),
    getBytes: (url, init) =>
      passed
        ? (page.getBytes as NonNullable<typeof page.getBytes>)(url, init)
        : Promise.resolve(check),
  };
  const shown: string[] = [];
  const gate = new SiteGate({
    http: browserHttp,
    async challenge(url) {
      shown.push(url);
      passed = true;
      return "passed";
    },
  });
  const result = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, maxSources: 1 },
    { ...context(plain), gate },
  );
  assert.deepEqual(shown, ["https://doi.org/10.1000/doi"]);
  assert.equal(result.results[0]?.outcome, "stored", JSON.stringify(result.results));
});

const checkPage = {
  status: 403,
  headers: {},
  body: "<title>Just a moment...</title><script src='/cdn-cgi/challenge-platform/x'></script>",
};
const emptyEuropePmc = {
  "www.ebi.ac.uk/europepmc/webservices/rest/search": {
    status: 200,
    headers: {},
    body: JSON.stringify({ resultList: { result: [] } }),
  },
};

test("the article's PDF on another host than the passed page is fetched through the session the person passed (ADR-0028 d.4)", async () => {
  const plain = recordedHttp({
    ...emptyEuropePmc,
    "doi.org": checkPage,
    "assets.example": checkPage,
  });
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
  const page = recordedHttp({
    "doi.org/10.1000/doi": {
      status: 200,
      headers: {},
      body: '<meta name="citation_pdf_url" content="https://assets.example/pdf/a.pdf">',
    },
    "assets.example/pdf": { status: 200, headers: {}, body: "", bytes: pdf },
  });
  let passed = false;
  const asked: string[] = [];
  const browserHttp: typeof page = {
    get: (url, init) => {
      asked.push(url);
      return passed ? page.get(url, init) : Promise.resolve(checkPage);
    },
    getBytes: (url, init) => {
      asked.push(url);
      return passed
        ? (page.getBytes as NonNullable<typeof page.getBytes>)(url, init)
        : Promise.resolve(checkPage);
    },
  };
  const gate = new SiteGate({
    http: browserHttp,
    async challenge() {
      passed = true;
      return "passed";
    },
  });
  const result = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, maxSources: 1 },
    { ...context(plain), gate },
  );
  assert.equal(result.results[0]?.outcome, "stored", JSON.stringify(result.results));
  assert.ok(asked.includes("https://assets.example/pdf/a.pdf"), asked.join(" "));
});

test("a work a check stood in front of stays the person's to open when no file came after the pass", async () => {
  // Wiley, live: after the pass its /doi/pdf/ address answers its HTML reader, not the file. The copy exists and the
  // person can open it: "no open copy" would be false.
  const plain = recordedHttp({
    ...emptyEuropePmc,
    "doi.org": checkPage,
    "assets.example": checkPage,
  });
  const page = recordedHttp({
    "doi.org/10.1000/doi": {
      status: 200,
      headers: {},
      body: '<meta name="citation_pdf_url" content="https://assets.example/pdf/a.pdf">',
    },
    "assets.example/pdf": {
      status: 200,
      headers: { "content-type": "text/html" },
      body: "<html>reader</html>",
    },
  });
  let passed = false;
  const browserHttp: typeof page = {
    get: (url, init) => (passed ? page.get(url, init) : Promise.resolve(checkPage)),
    getBytes: (url, init) =>
      passed
        ? (page.getBytes as NonNullable<typeof page.getBytes>)(url, init)
        : Promise.resolve(checkPage),
  };
  const gate = new SiteGate({
    http: browserHttp,
    async challenge() {
      passed = true;
      return "passed";
    },
  });
  const result = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, maxSources: 1 },
    { ...context(plain), gate },
  );
  assert.equal(result.results[0]?.outcome, "open_it_yourself", JSON.stringify(result.results));
});

test("a PDF linked from a page of a site the person did not pass stays plain, and is blocked", async () => {
  const plain = recordedHttp({
    ...emptyEuropePmc,
    "doi.org/10.1000/doi": {
      status: 200,
      headers: {},
      body: '<meta name="citation_pdf_url" content="https://assets.example/pdf/a.pdf">',
    },
    "assets.example": checkPage,
  });
  const asked: string[] = [];
  const gate = new SiteGate({
    http: {
      get: async (url) => {
        asked.push(url);
        return checkPage;
      },
      getBytes: async (url) => {
        asked.push(url);
        return checkPage;
      },
    },
    async challenge() {
      return "passed";
    },
  });
  // A different site was passed earlier in the pass; that gives nothing to this one.
  await gate.blocked("https://elsewhere.example/x");
  asked.length = 0;
  const result = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, maxSources: 1 },
    { ...context(plain), gate },
  );
  assert.equal(result.results[0]?.outcome, "open_it_yourself", JSON.stringify(result.results));
  assert.equal(result.results[0]?.blocked?.url, "https://assets.example/pdf/a.pdf");
  assert.deepEqual(asked, []);
});

test("a work a publisher profile matches is stored from its address, and the attempt records the profile (ADR-0070)", async () => {
  const profile = {
    id: "demo-publisher",
    name: "Demo",
    version: 4,
    verified: null,
    origin: "project" as const,
    doiPrefixes: ["10.1000"],
    hosts: ["pub.example"],
    fullText: [{ url: "https://pub.example/pdf/{doi}", expect: "pdf" as const }],
  };
  const http = recordedHttp({
    "pub.example/pdf/10.1000/doi": {
      status: 200,
      headers: {},
      body: "",
      bytes: Buffer.from("%PDF-1.4\nthe article"),
    },
  });
  const run = await runAcquisition(
    { ...options(), sourceIds: ["S-0005"], includeUnknown: true, requestBudget: 20, maxSources: 1 },
    { ...context(http), profiles: [profile] },
  );
  assert.equal(run.stored, 1);
  const saved = loadCatalogState(root).state.acquisitions.find((r) => r.sourceId === "S-0005");
  const tagged = saved?.attempts.filter((a) => a.profile !== undefined) ?? [];
  assert.deepEqual(
    tagged.map((a) => [a.outcome, a.profile]),
    [["stored", { id: "demo-publisher", origin: "project", version: 4 }]],
  );
});

test("a check that nobody answers holds the works of its site and none of the others", async () => {
  const plain = recordedHttp({
    ...emptyEuropePmc,
    "doi.org": checkPage,
  });
  let answer: (() => void) | undefined;
  const gate = new SiteGate({
    http: recordedHttp({ "doi.org": checkPage }),
    challenge: () =>
      new Promise((done) => {
        answer = () => done("skipped");
      }),
  });
  const ended: string[] = [];
  let waiting = 0;
  const pass = runAcquisition(
    { ...options(), includeUnknown: true, maxSources: 50, concurrency: 1 },
    {
      ...context(plain),
      gate,
      onWork: ({ sourceId }) => ended.push(sourceId),
      onProgress: ({ current }) => {
        waiting = Math.max(waiting, current.length);
      },
    },
  );
  // With one place only, a second work can begin just because the first one left it while it waits.
  const until = Date.now() + 5_000;
  while (waiting < 2 && Date.now() < until) await new Promise((later) => setTimeout(later, 20));
  assert.ok(waiting >= 2, "the works after the one that waits were begun");
  while (answer === undefined) await new Promise((later) => setTimeout(later, 20));
  answer();
  const result = await pass;
  assert.equal(result.attempted, result.results.length);
  assert.equal(new Set(ended).size, ended.length, "each work ends once");
  assert.ok(ended.length >= 2);
});

test("a work whose known open copy was not reached failed; one with none has no open copy", () => {
  const attempt = (source: "metadata" | "landing-page", outcome: "error" | "no_location") => ({
    source,
    outcome,
    url: "https://press.example/a.pdf",
  });
  assert.equal(outcomeOf("not_found", [attempt("metadata", "error")]).outcome, "failed");
  assert.equal(
    outcomeOf("not_found", [attempt("landing-page", "no_location")]).outcome,
    "no_open_copy",
  );
});

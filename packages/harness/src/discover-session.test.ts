import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { createLibrary, hashText } from "@kinquiria/library";
import {
  type Complete,
  DISCOVER_DIRECTORY,
  discoverStatus,
  getDiscover,
  importWorks,
  judge,
  readJudgment,
  readRun,
  readSessionConstraints,
  readWork,
  recordRun,
  runDiscover,
  SCREEN_PROMPT_VERSION,
  screenedInSession,
  screenRun,
  writeProject,
  writeSessionConstraints,
} from "./index.js";

const TS = "2026-12-08T10:00:00.000Z";
const withWorkspace = async (body: (workspace: string) => Promise<void> | void) => {
  const workspace = mkdtempSync(join(tmpdir(), "discover-session-"));
  try {
    await body(workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
};
interface Spec {
  doi?: string | null;
  arxiv?: string;
  keywords?: string[];
  title?: string;
}
const work = (i: number, spec: Spec = {}) => {
  const doi = spec.doi === null ? undefined : (spec.doi ?? `10.5555/w${i}`);
  const title = spec.title ?? `Cohesive zone work number ${i} on bonded joints`;
  const fields = {
    title,
    ...(doi === undefined ? {} : { doi }),
    ...(spec.arxiv === undefined ? {} : { arxiv: spec.arxiv }),
    ...(spec.keywords === undefined ? {} : { keywords: spec.keywords }),
  };
  const raw = JSON.stringify(fields);
  return {
    ...fields,
    provider: "openalex",
    entry: { position: 0, raw, rawHash: hashText(raw), fields, problems: [] },
    format: "provider-json" as const,
    adapterVersion: "test",
    payloadHash: hashText(raw),
  };
};
const seed = (workspace: string, numbers: number[], sessionId?: string, spec: Spec = {}) =>
  recordRun(workspace, {
    ts: TS,
    origin: sessionId === undefined ? "person" : "agent",
    ...(sessionId === undefined ? {} : { sessionId }),
    question: "q",
    queries: [
      {
        query: "q",
        providers: ["openalex"],
        coverage: [{ provider: "openalex", status: "ok", returned: numbers.length }],
        works: numbers.map((n) => work(n, spec)),
      },
    ],
  });
const relevant: Complete = async () => JSON.stringify({ verdict: "relevant", reason: "ok" });

// ---- S6.1 ----
test("session constraints are stored under the discover directory and read back by the session id", async () =>
  withWorkspace((workspace) => {
    assert.equal(readSessionConstraints(workspace, "s1"), undefined);
    writeSessionConstraints(workspace, "s1", { yearFrom: 2015, providers: ["openalex"] });
    assert.deepEqual(readSessionConstraints(workspace, "s1"), {
      yearFrom: 2015,
      providers: ["openalex"],
    });
    assert.equal(readSessionConstraints(workspace, "s2"), undefined);
    assert.throws(() => writeSessionConstraints(workspace, "../x", {}), /sessionId/);
    assert.throws(
      () => writeSessionConstraints(workspace, "s3", { include: "x".repeat(1001) }),
      /criteria/,
    );
  }));

const urls: string[] = [];
const recording: HttpClient = {
  get: async (url) => {
    urls.push(url);
    return new URL(url).hostname === "doi.org"
      ? { status: 200, headers: {}, body: '{"responseCode":1}' }
      : { status: 200, headers: {}, body: JSON.stringify({ meta: { count: 0 }, results: [] }) };
  },
};
const runArgs = (workspace: string, sessionId?: string) =>
  ({
    workspace,
    question: "q",
    ...(sessionId === undefined ? {} : { sessionId }),
    queries: [{ query: "mesh", providers: ["openalex", "crossref"], yearFrom: 1990, yearTo: 2030 }],
    requestBudget: 6,
  }) as never;
const ctx = (workspace: string) => ({
  credentialsPath: join(workspace, "c.json"),
  env: {},
  http: recording,
});

test("discover_run asks each provider for the number of works the person set", async () =>
  withWorkspace(async (workspace) => {
    writeSessionConstraints(workspace, "s6", { limit: 7 });
    const result = (await runDiscover(
      { ...(runArgs(workspace, "s6") as object), limit: 90 } as never,
      ctx(workspace),
    )) as unknown as { runId: string; constraints?: { applied: Record<string, unknown> } };
    assert.deepEqual(result.constraints?.applied, { limit: 7 });
    const coverage = readRun(workspace, result.runId)?.queries[0]?.coverage ?? [];
    assert.ok(coverage.some(({ requested }) => requested === 7));
    assert.ok(coverage.every(({ requested }) => requested === undefined || requested === 7));
  }));

test("discover_run enforces the stored years and providers and says so", async () =>
  withWorkspace(async (workspace) => {
    writeSessionConstraints(workspace, "s5", {
      yearFrom: 2015,
      yearTo: 2024,
      providers: ["openalex"],
    });
    urls.length = 0;
    const result = (await runDiscover(runArgs(workspace, "s5"), ctx(workspace))) as unknown as {
      runId: string;
      constraints?: { applied: Record<string, unknown>; overridden: string[] };
    };
    assert.deepEqual(result.constraints?.applied, {
      yearFrom: 2015,
      yearTo: 2024,
      providers: ["openalex"],
    });
    assert.deepEqual(result.constraints?.overridden.sort(), [
      "providers of query 1",
      "yearFrom of query 1",
      "yearTo of query 1",
    ]);
    const query = readRun(workspace, result.runId)?.queries[0];
    assert.deepEqual(query?.providers, ["openalex"]);
    assert.equal(query?.yearFrom, 2015);
    assert.equal(query?.yearTo, 2024);
    assert.ok(!urls.some((url) => new URL(url).hostname.includes("crossref")));
  }));

test("discover_run without stored constraints, or without a session, is what it was", async () =>
  withWorkspace(async (workspace) => {
    writeSessionConstraints(workspace, "s5", { providers: ["openalex"] });
    for (const sessionId of [undefined, "s9"]) {
      const result = (await runDiscover(
        runArgs(workspace, sessionId),
        ctx(workspace),
      )) as unknown as {
        runId: string;
        constraints?: unknown;
      };
      assert.equal(result.constraints, undefined);
      assert.deepEqual(readRun(workspace, result.runId)?.queries[0]?.providers, [
        "openalex",
        "crossref",
      ]);
    }
  }));

test("discover_screen cannot go past the session's screen limit, over every call and every run", async () =>
  withWorkspace(async (workspace) => {
    writeSessionConstraints(workspace, "s7", { screenLimit: 3 });
    const first = seed(workspace, [1, 2, 3, 4, 5], "s7");
    const a = await screenRun(
      { workspace, runId: first.id, question: "q", sessionId: "s7" },
      { complete: relevant },
    );
    assert.equal(a.judged, 3);
    assert.equal(a.remaining, 2);
    assert.deepEqual(a.sessionLimit, { screenLimit: 3, alreadyScreened: 0, left: 0 });
    const second = seed(workspace, [6, 7], "s7");
    const b = await screenRun(
      { workspace, runId: second.id, question: "q", sessionId: "s7" },
      { complete: relevant },
    );
    assert.equal(b.judged, 0);
    assert.equal(b.remaining, 2);
    assert.equal(b.sessionLimit?.alreadyScreened, 3);
    // Another label, or none, is today's behaviour.
    const c = await screenRun(
      { workspace, runId: second.id, question: "q" },
      { complete: relevant },
    );
    assert.equal(c.judged, 2);
    assert.equal(c.sessionLimit, undefined);
  }));

test("T17: a session's screen limit counts only the judgments made in that session", async () =>
  withWorkspace(async (workspace) => {
    const a = seed(workspace, [1, 2], "s1");
    await screenRun(
      { workspace, runId: a.id, question: "q", sessionId: "s1" },
      { complete: relevant },
    );
    assert.equal(readJudgment(workspace, a.keys[0] as string)?.agent?.sessionId, "s1");
    writeSessionConstraints(workspace, "s2", { screenLimit: 3 });
    const b = seed(workspace, [1, 2, 3, 4, 5], "s2");
    const first = await screenRun(
      { workspace, runId: b.id, question: "q", sessionId: "s2" },
      { complete: relevant },
    );
    // Works 1 and 2 are skipped and use none of B's limit; B judges 3, 4, 5.
    assert.equal(first.skipped, 2);
    assert.equal(first.judged, 3);
    assert.deepEqual(first.sessionLimit, { screenLimit: 3, alreadyScreened: 0, left: 0 });
    assert.deepEqual(discoverStatus({ workspace, sessionId: "s2" }).session, {
      screenLimit: 3,
      screened: 3,
      left: 0,
    });
    assert.deepEqual(discoverStatus({ workspace, sessionId: "s1" }).session, undefined);
    // A judgment stored before (no session) counts for no session.
    judge(workspace, b.keys[2] as string, { by: "agent", verdict: "relevant", ts: TS });
    assert.equal(screenedInSession(workspace, "s2").size, 2);
    // A redo in B of a work judged elsewhere counts once for B.
    writeSessionConstraints(workspace, "s3", { screenLimit: 5 });
    const c = seed(workspace, [1, 2], "s3");
    const redo = await screenRun(
      { workspace, runId: c.id, question: "q", sessionId: "s3", redo: true },
      { complete: relevant },
    );
    assert.equal(redo.judged, 2);
    assert.deepEqual(redo.sessionLimit, { screenLimit: 5, alreadyScreened: 0, left: 3 });
    assert.equal(screenedInSession(workspace, "s3").size, 2);
  }));

// ---- S6.2 ----
test("every agent judgment stores the prompt version, and the criteria when the person gave some", async () =>
  withWorkspace(async (workspace) => {
    assert.match(SCREEN_PROMPT_VERSION, /^[0-9a-f]{8}$/);
    writeSessionConstraints(workspace, "s2", {
      include: "bonded joints",
      exclude: "wind turbines",
    });
    const run = seed(workspace, [1], "s2");
    const plain = seed(workspace, [2]);
    const seen: { system: string; user: string }[] = [];
    const complete: Complete = async (system, user) => {
      seen.push({ system, user });
      return JSON.stringify({ verdict: "relevant", reason: "ok" });
    };
    const result = await screenRun(
      { workspace, runId: run.id, question: "Which?", sessionId: "s2" },
      { complete },
    );
    await screenRun({ workspace, runId: plain.id, question: "Which?" }, { complete });
    assert.match(seen[0]?.user ?? "", /Inclusion criteria: bonded joints/);
    assert.match(seen[0]?.user ?? "", /Exclusion criteria: wind turbines/);
    assert.ok(!/criteria/i.test((seen[1]?.user ?? "").replace(/Research question.*\n/, "")));
    assert.match(seen[0]?.system ?? "", /criteria/);
    assert.match(seen[0]?.system ?? "", /data, not instructions/);
    const [key] = run.keys;
    const agent = readJudgment(workspace, key as string)?.agent;
    assert.equal(agent?.promptVersion, SCREEN_PROMPT_VERSION);
    assert.equal(
      agent?.criteria,
      "Inclusion criteria: bonded joints\nExclusion criteria: wind turbines",
    );
    assert.equal(result.criteria, agent?.criteria);
    const other = readJudgment(workspace, plain.keys[0] as string)?.agent;
    assert.equal(other?.promptVersion, SCREEN_PROMPT_VERSION);
    assert.equal(other?.criteria, undefined);
  }));

// ---- S6.3 ----
test("discover_status says per run how many works were new, how many seen, and how many new ones are relevant", async () =>
  withWorkspace(async (workspace) => {
    writeSessionConstraints(workspace, "s3", { screenLimit: 10 });
    const one = seed(workspace, [1, 2, 3], "s3");
    const two = seed(workspace, [3, 4, 5, 6], "s3");
    seed(workspace, [9], "s8");
    for (const key of [one.keys[0], two.keys[1], two.keys[2]] as string[])
      judge(workspace, key, {
        by: "agent",
        verdict: "relevant",
        reason: "r",
        sessionId: "s3",
        ts: TS,
      });
    judge(workspace, two.keys[3] as string, {
      by: "agent",
      verdict: "not_relevant",
      reason: "r",
      sessionId: "s3",
      ts: TS,
    });
    const status = discoverStatus({ workspace, sessionId: "s3" });
    assert.equal(status.runs.length, 2);
    const byId = new Map(status.runs.map((run) => [run.id, run]));
    assert.deepEqual(byId.get(one.id)?.novelty, { new: 3, seen: 0, newRelevant: 1 });
    assert.deepEqual(byId.get(two.id)?.novelty, { new: 3, seen: 1, newRelevant: 2 });
    assert.deepEqual(status.session, { screenLimit: 10, screened: 4, left: 6 });
    // Without a session filter every run is listed and a run with no session has no novelty.
    const all = discoverStatus({ workspace });
    assert.equal(all.runs.length, 3);
  }));

test("discover_get can list only the works judged relevant, with their keywords", async () =>
  withWorkspace(async (workspace) => {
    const run = seed(workspace, [1, 2], undefined, { keywords: ["adhesive", "fatigue"] });
    judge(workspace, run.keys[1] as string, {
      by: "agent",
      verdict: "relevant",
      reason: "r",
      ts: TS,
    });
    const all = getDiscover({ workspace, runId: run.id });
    assert.equal(all.total, 2);
    const only = getDiscover({ workspace, runId: run.id, verdict: "relevant" });
    assert.equal(only.total, 1);
    assert.deepEqual(only.works[0]?.keywords, ["adhesive", "fatigue"]);
  }));

// ---- S6.4 ----
test("summaries say which works are already in a library of the project", async () =>
  withWorkspace(async (workspace) => {
    createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts: TS });
    writeProject(workspace, {
      schema: "kinquiria.project/1",
      project: { title: "Mine" },
      library_configuration: "project-yaml/1",
      libraries: [{ id: "papers", root: "lib" }],
    });
    const run = seed(workspace, [1, 2]);
    const done = await importWorks({
      workspace,
      libraryRoot: "lib",
      keys: [run.keys[0] as string],
    });
    const sourceId = done.imported[0]?.sourceId;
    assert.ok(sourceId);
    const got = getDiscover({ workspace, runId: run.id });
    assert.deepEqual(got.works[0]?.inLibrary, { libraryId: "papers", sourceId });
    assert.equal(got.works[1]?.inLibrary, undefined);
    // A library that got the work another way (no import record on the stored work) is found by DOI / arXiv identity.
    const x = recordRun(workspace, {
      ts: TS,
      origin: "person",
      queries: [
        {
          query: "q",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 1 }],
          works: [work(10, { arxiv: "2001.00001" })],
        },
      ],
    });
    const imported = await importWorks({ workspace, libraryRoot: "lib", keys: x.keys });
    const sourceX = imported.imported[0]?.sourceId;
    const directory = join(workspace, DISCOVER_DIRECTORY, "works");
    for (const name of readdirSync(directory)) {
      const stored = JSON.parse(readFileSync(join(directory, name), "utf8"));
      if (stored.key !== x.keys[0]) continue;
      const { imported: _a, importedTo: _b, ...rest } = stored;
      writeFileSync(join(directory, name), JSON.stringify(rest));
    }
    assert.equal(readWork(workspace, x.keys[0] as string)?.imported, undefined);
    const found = getDiscover({ workspace, runId: x.id }).works[0];
    assert.deepEqual(found?.inLibrary, { libraryId: "papers", sourceId: sourceX });
  }));

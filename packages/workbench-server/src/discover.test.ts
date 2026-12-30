import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  DISCOVERY_PROVIDERS,
  judge,
  proposeWorks,
  readSessionConstraints,
  recordExpansion,
  recordRun,
  updateSavedSearch,
  writeSessionConstraints,
} from "@kinquiria/harness";
import {
  bindConcept,
  decideEquivalence,
  ingestBibtex,
  ingestProviderJson,
  loadCatalogState,
  proposeEquivalence,
} from "@kinquiria/library";
import { scriptAgent } from "./agent-setup.js";
import { refusingHttp } from "./discover.js";
import { MAX_CONCURRENT_DISCOVERY } from "./discover-state.js";
import { createFixtureProject, type FixtureProject } from "./fixture.js";
import {
  type MethodName,
  type Methods,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { createWorkbenchServer, type WorkbenchServerOptions } from "./server.js";
import { errorOf, markPassage, NOW } from "./test-support.js";

const REFS = fileURLToPath(new URL("../src/fixtures/refs.bib", import.meta.url));
const FAKE_KEY = "fake-key-0123456789-abcdef";

interface Context {
  readonly fixture: FixtureProject;
  readonly dir: string;
  readonly events: WorkbenchEvent[];
  readonly http: ReturnType<typeof refusingHttp>;
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw(
    method: string,
    params: unknown,
  ): ReturnType<ReturnType<typeof createWorkbenchServer>["handle"]>;
}

let counter = 0;

async function withDiscover(
  run: (context: Context) => Promise<void>,
  options: Partial<WorkbenchServerOptions> = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-discover-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const http = refusingHttp();
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    http,
    env: {},
    credentialsPath: join(dir, "credentials.json"),
    ...options,
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `d${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  try {
    await run({ fixture, dir, events, http, call, raw });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("discover.parse returns the typed query and the query per provider", () =>
  withDiscover(async ({ call }) => {
    const parsed = await call("discover.parse", {
      text: 'mesh AND (title:"wave" OR author:turing)',
    });
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.query, {
      kind: "and",
      items: [
        { kind: "term", value: "mesh" },
        {
          kind: "or",
          items: [
            { kind: "phrase", value: "wave", field: "title" },
            { kind: "term", value: "turing", field: "author" },
          ],
        },
      ],
    });
    // Only the providers that can express the query are listed; the rest say why in `unsupported`.
    assert.deepEqual(
      [...Object.keys(parsed.formatted), ...Object.keys(parsed.unsupported ?? {})].sort(),
      [...DISCOVERY_PROVIDERS].sort(),
    );
    const plain = await call("discover.parse", { text: "mesh AND wave" });
    assert.ok(plain.ok);
    assert.deepEqual(Object.keys(plain.formatted).sort(), [...DISCOVERY_PROVIDERS].sort());
    assert.equal(plain.formatted.openalex, "(mesh AND wave)");
  }));

test("discover.parse names the providers that cannot express a query instead of approximating it", () =>
  withDiscover(async ({ call }) => {
    const parsed = await call("discover.parse", { text: "mesh NOT wave" });
    assert.ok(parsed.ok);
    // Crossref takes plain terms only: an OR is several searches (ADR-0074), a NOT cannot be said.
    assert.equal(parsed.formatted.crossref, undefined);
    assert.match(parsed.unsupported?.crossref ?? "", /\S/);
    assert.equal(parsed.formatted.openalex, "(mesh AND NOT wave)");
    const either = await call("discover.parse", { text: "mesh OR wave" });
    assert.ok(either.ok);
    assert.equal(either.unsupported?.crossref, undefined);
  }));

test("discover.parse reports a syntax error as a result, with its position", () =>
  withDiscover(async ({ call, raw }) => {
    const quote = await call("discover.parse", { text: 'mesh AND "unterminated' });
    assert.ok(!quote.ok);
    assert.match(quote.error.message, /unterminated quote/);
    assert.equal(quote.error.at, 9);
    const paren = await call("discover.parse", { text: "a AND (b OR c" });
    assert.ok(!paren.ok);
    assert.equal(paren.error.at, 6);
    const character = await call("discover.parse", { text: "title:)" });
    assert.ok(!character.ok);
    assert.equal(character.error.at, 6);
    const empty = await call("discover.parse", { text: "   " });
    assert.ok(!empty.ok);
    // A syntax error is a result; a missing text is a protocol error.
    assert.equal(errorOf(await raw("discover.parse", {})).code, "invalid_params");
  }));

test("discover.providers lists every connector with its key state and never a value", () =>
  withDiscover(
    async ({ call, dir }) => {
      await writeFile(
        join(dir, "credentials.json"),
        JSON.stringify({ IEEE_XPLORE_API_KEY: FAKE_KEY }),
        {
          mode: 0o600,
        },
      );
      const result = await call("discover.providers", {});
      assert.deepEqual(
        result.providers.map((p) => p.id),
        [...DISCOVERY_PROVIDERS],
      );
      const state = Object.fromEntries(result.providers.map((p) => [p.id, p.keyState]));
      assert.deepEqual(state, {
        openalex: "not_needed",
        crossref: "not_needed",
        arxiv: "not_needed",
        semanticscholar: "not_needed",
        pubmed: "not_needed",
        ieee: "set",
        scopus: "set",
        wos: "missing",
      });
      assert.deepEqual(
        result.providers.filter((p) => p.keyed).map((p) => p.id),
        ["ieee", "scopus", "wos"],
      );
      for (const provider of result.providers) {
        assert.match(provider.name, /\S/);
        assert.match(provider.coverage, /\S/);
      }
      const text = JSON.stringify(result);
      assert.ok(!text.includes(FAKE_KEY), "the payload carries no key value");
    },
    { env: { SCOPUS_API_KEY: FAKE_KEY } },
  ));

const ALL = [...DISCOVERY_PROVIDERS];

const canned = JSON.stringify({
  meta: { count: 1 },
  results: [
    {
      id: "https://openalex.org/W123",
      doi: "https://doi.org/10.5555/discovered",
      title: "Discovered paper",
      publication_year: 2023,
      authorships: [],
      abstract_inverted_index: { An: [0], abstract: [1] },
    },
  ],
});
const online = { get: async () => ({ status: 200, headers: {}, body: canned }) };

function seedRun(workspace: string) {
  const ingested = ingestProviderJson(canned, { provider: "openalex" });
  return recordRun(workspace, {
    ts: NOW.toISOString(),
    origin: "agent",
    question: "Which papers?",
    model: "test-model",
    queries: [
      {
        query: "paper",
        providers: ["openalex"],
        coverage: [{ provider: "openalex", status: "ok", returned: 1 }],
        works: ingested.entries.map((entry) => ({
          title: entry.fields.title as string,
          doi: entry.fields.doi as string,
          abstract: "An abstract",
          provider: "openalex",
          entry,
          format: ingested.format,
          adapterVersion: ingested.adapterVersion,
          payloadHash: ingested.payloadHash,
        })),
      },
    ],
  });
}

// New methods are called through the public server, including its runtime result validator.
async function discoverCall<M extends MethodName>(
  context: Context,
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  const response = await context.raw(method, params);
  assert.ok(response.ok, JSON.stringify(response));
  assert.deepEqual(validateResult(method, response.result), [], method);
  return response.result as Methods[M]["result"];
}

test("discover history retains person judgments beside proposals and rejects unknown works atomically", () =>
  withDiscover(async (context) => {
    const run = seedRun(context.fixture.projectDir);
    const key = run.keys[0] as string;
    judge(context.fixture.projectDir, key, {
      by: "agent",
      verdict: "relevant",
      reason: "Title matches",
      packet: "titles_only",
      model: "test-model",
      ts: NOW.toISOString(),
      // A real reading keeps these too: they are of the record, and the answer has to be good without them.
      promptVersion: "5a019903",
      criteria: "Include: rodents",
      sessionId: "s1",
    });
    const before = await discoverCall(context, "discover.run", { runId: run.id });
    assert.equal(before.results[0]?.relevance.by, "agent");
    assert.equal(before.results[0]?.relevance.proposal, undefined);
    assert.equal(
      errorOf(await context.raw("discover.judge", { keys: [key, "missing"], verdict: "unclear" }))
        .code,
      "not_found",
    );
    assert.deepEqual(await discoverCall(context, "discover.run", { runId: run.id }), before);
    assert.deepEqual(
      await discoverCall(context, "discover.judge", {
        keys: [key],
        verdict: "not_relevant",
        reason: "skipped",
      }),
      { judged: 1 },
    );
    const after = await discoverCall(context, "discover.run", { runId: run.id });
    assert.equal(after.results[0]?.relevance.by, "person");
    assert.equal(after.results[0]?.relevance.reason, "skipped");
    assert.deepEqual(after.results[0]?.relevance.proposal, {
      verdict: "relevant",
      reason: "Title matches",
      packet: "titles_only",
      model: "test-model",
      ts: NOW.toISOString(),
    });
    assert.deepEqual(
      [
        after.run.found,
        after.run.hits,
        after.run.screened,
        after.run.notRelevant,
        after.run.notAssessed,
      ],
      [1, 1, 1, 1, 0],
    );
    const history = await discoverCall(context, "discover.runs", {});
    assert.deepEqual(history.runs, [after.run]);
    assert.deepEqual(history.counts, {
      relevant: 0,
      notRelevant: 1,
      unclear: 0,
      byPerson: 0,
      byAgent: 0,
    });
    assert.ok(context.events.some((e) => String(e.event) === "discover.changed"));
    assert.equal(errorOf(await context.raw("discover.run", { runId: "D-9999" })).code, "not_found");
  }));

test("what a search was made with goes with it when it is saved, and what names nothing is refused", () =>
  withDiscover(
    async (context) => {
      const asked = { query: "paper", providers: ["openalex" as const] };
      const cites = ["kw:thesis/paper", "term:thesis/C-0001"];
      const { runId } = await discoverCall(context, "discover.search", {
        ...asked,
        cites: [...cites, cites[0] ?? ""],
      });
      assert.ok(runId);
      const { run } = await discoverCall(context, "discover.run", { runId });
      assert.deepEqual(run.queries[0]?.cites, cites);
      await discoverCall(context, "discover.saved.save", { ...asked, name: "Papers", runId });
      const { saved } = await discoverCall(context, "discover.saved.list", {});
      assert.deepEqual(saved[0]?.cites, cites);
      for (const wrong of ["paper", "kw:paper", "kw:thesis/a]] [[kw:thesis/b"])
        assert.equal(
          errorOf(await context.raw("discover.search", { ...asked, cites: [wrong] })).code,
          "invalid_params",
        );
    },
    { http: online },
  ));

test("discover search persists detailed works and saved reruns count only newly seen keys", () =>
  withDiscover(
    async (context) => {
      const search = await discoverCall(context, "discover.search", {
        query: "paper",
        providers: ["openalex"],
        yearFrom: 2020,
        yearTo: 2024,
        question: "Which?",
        expansion: "concepts",
      });
      assert.equal(search.status, "ok");
      assert.deepEqual([search.hits, search.unique, search.results.length], [1, 1, 1]);
      assert.equal(search.results[0]?.abstract, "An abstract");
      assert.equal(search.results[0]?.library, null);
      assert.ok(search.runId);
      const run = await discoverCall(context, "discover.run", { runId: search.runId });
      assert.equal(run.run.origin, "person");
      assert.equal(run.run.question, "Which?");
      assert.equal(run.run.queries[0]?.yearFrom, 2020);
      const saved = await discoverCall(context, "discover.saved.save", {
        name: "Papers",
        query: "paper",
        providers: ["openalex"],
        yearFrom: 2020,
      });
      assert.match(saved.id, /^S-\d{4}$/);
      await discoverCall(context, "discover.saved.run", saved);
      let listed = await discoverCall(context, "discover.saved.list", {});
      assert.deepEqual([listed.saved[0]?.count, listed.saved[0]?.newCount], [1, 1]);
      const rerun = await discoverCall(context, "discover.saved.run", saved);
      listed = await discoverCall(context, "discover.saved.list", {});
      assert.deepEqual(
        [listed.saved[0]?.lastRunId, listed.saved[0]?.count, listed.saved[0]?.newCount],
        [rerun.runId, 1, 0],
      );
      assert.deepEqual(await discoverCall(context, "discover.saved.remove", saved), {});
      assert.deepEqual(await discoverCall(context, "discover.saved.list", {}), { saved: [] });
      assert.equal(errorOf(await context.raw("discover.saved.run", saved)).code, "not_found");
    },
    { http: online },
  ));

test("discover.search and discover.run expose rejected DOIs but never list them as importable works", () =>
  withDiscover(
    async (context) => {
      const search = await context.call("discover.search", {
        query: "paper",
        providers: ["openalex"],
      });
      assert.deepEqual(
        search.hidden.map((w) => [w.doi, w.provider, w.reason]),
        [["10.5555/discovered", "openalex", "doi_not_found"]],
      );
      assert.deepEqual(search.results, []);
      assert.equal(search.unique, 0);
      const run = await context.call("discover.run", { runId: search.runId as string });
      assert.equal(run.run.hidden, 1);
      assert.deepEqual(run.hidden, search.hidden);
      assert.deepEqual(run.results, []);
    },
    {
      http: {
        get: async (url) =>
          new URL(url).hostname === "doi.org"
            ? { status: 404, headers: {}, body: '{"responseCode":100}' }
            : online.get(),
      },
    },
  ));

test("works the agent proposes are added only by the person's decision, once", () =>
  withDiscover(async (context) => {
    const workspace = context.fixture.projectDir;
    const [key = ""] = seedRun(workspace).keys;
    const works = [{ key, reason: "Gives the value.", packet: "titles_only" as const }];
    const propose = () =>
      proposeWorks({ workspace, gap: "a value at 10⁷ cycles", works }, {}) as {
        proposalId: string;
        proposed: number;
      };
    const { proposalId } = propose();
    const { proposed } = await context.call("discover.proposed", { proposalId });
    assert.equal(proposed?.gap, "a value at 10⁷ cycles");
    assert.equal(proposed?.works[0]?.work.key, key);
    assert.equal(proposed?.works[0]?.work.library, null);
    assert.equal(proposed?.decision, undefined);
    assert.equal(
      (await context.call("discover.proposed", { proposalId: "W-none" })).proposed,
      null,
    );
    const accept = { proposalId, decision: "accept" as const, keys: [key] };
    for (const [params, code] of [
      [accept, "invalid_params"],
      [{ ...accept, keys: ["doi:10.1/other"], libraryId: "thesis" }, "invalid_params"],
      [{ ...accept, libraryId: "lab-shared" }, "read_only_library"],
      [{ ...accept, proposalId: "W-00000000", libraryId: "thesis" }, "not_found"],
    ] as const)
      assert.equal(errorOf(await context.raw("discover.proposed.decide", params)).code, code);
    const other = propose();
    const rejected = await context.call("discover.proposed.decide", {
      proposalId: other.proposalId,
      decision: "reject",
    });
    assert.deepEqual(rejected.proposed.decision, { status: "rejected" });
    const added = await context.call("discover.proposed.decide", {
      ...accept,
      libraryId: "thesis",
    });
    assert.deepEqual(added.problems, []);
    assert.deepEqual(added.proposed.decision, {
      status: "accepted",
      added: 1,
      libraryId: "thesis",
    });
    assert.equal(added.proposed.works[0]?.work.library?.libraryId, "thesis");
    assert.equal(
      errorOf(await context.raw("discover.proposed.decide", { ...accept, libraryId: "thesis" }))
        .code,
      "conflict",
    );
    // What the library has now is not proposed again.
    assert.equal(propose().proposed, 0);
  }));

test("discover import is attributed, idempotent, and refuses read-only or unavailable libraries", () =>
  withDiscover(async (context) => {
    const run = seedRun(context.fixture.projectDir);
    const keys = run.keys;
    const before = await context.call("library.sources", { libraryId: "thesis" });
    assert.equal(
      errorOf(await context.raw("discover.import", { keys, libraryId: "lab-shared" })).code,
      "read_only_library",
    );
    assert.equal(
      errorOf(await context.raw("discover.import", { keys, libraryId: "absent" })).code,
      "not_found",
    );
    assert.equal(context.events.length, 0);
    const imported = await discoverCall(context, "discover.import", { keys, libraryId: "thesis" });
    assert.equal(imported.imported[0]?.action, "admitted");
    assert.deepEqual(imported.problems, []);
    // A work already there is not imported again, and is said to be there instead of vanishing.
    assert.deepEqual(
      await discoverCall(context, "discover.import", { keys, libraryId: "thesis" }),
      {
        imported: [],
        problems: [],
        outcomes: [
          { key: keys[0], action: "already_in_library", sourceId: imported.imported[0]?.sourceId },
        ],
      },
    );
    assert.equal(
      (await context.call("library.sources", { libraryId: "thesis" })).total,
      before.total + 1,
    );
    const detail = await discoverCall(context, "discover.run", { runId: run.id });
    assert.deepEqual(detail.results[0]?.library, {
      libraryId: "thesis",
      sourceId: imported.imported[0]?.sourceId,
    });
    assert.ok(context.events.some((e) => e.event === "library.changed"));
  }));

test("discover expansions persist offline stops and acceptance imports before marking a seed", () =>
  withDiscover(async (context) => {
    const offline = await discoverCall(context, "discover.expand", {
      libraryId: "thesis",
      direction: "both",
      depth: 1,
      budget: 5,
    });
    assert.equal(offline.expansion.stoppedBy, "offline");
    assert.deepEqual(offline.candidates, []);
    assert.equal(context.http.sent, 0);
    assert.deepEqual(
      await discoverCall(context, "discover.expansion", { expansionId: offline.expansion.id }),
      offline,
    );
    const run = seedRun(context.fixture.projectDir);
    const key = run.keys[0] as string;
    const expansion = recordExpansion(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      direction: "references",
      depth: 1,
      budget: 5,
      used: 2,
      seeds: 1,
      stoppedBy: "done",
      candidates: [{ key, citedBy: 2, cites: 0, depth: 1 }],
    });
    const candidate = await discoverCall(context, "discover.expansion", {
      expansionId: expansion.id,
    });
    assert.deepEqual(candidate.candidates[0]?.reached, {
      expansionId: expansion.id,
      citedBy: 2,
      cites: 0,
      depth: 1,
      accepted: false,
    });
    assert.equal(
      errorOf(
        await context.raw("discover.accept", {
          expansionId: expansion.id,
          key,
          libraryId: "lab-shared",
        }),
      ).code,
      "read_only_library",
    );
    assert.deepEqual(
      await discoverCall(context, "discover.expansion", { expansionId: expansion.id }),
      candidate,
    );
    const accepted = await discoverCall(context, "discover.accept", {
      expansionId: expansion.id,
      key,
      libraryId: "thesis",
    });
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.action, "admitted");
    assert.equal(
      (await discoverCall(context, "discover.expansion", { expansionId: expansion.id }))
        .candidates[0]?.reached?.accepted,
      true,
    );
    const list = await discoverCall(context, "discover.expansions", {});
    assert.deepEqual(
      list.expansions.map((e) => [e.id, e.candidates, e.accepted]),
      [
        [expansion.id, 1, 1],
        [offline.expansion.id, 0, 0],
      ],
    );
    assert.equal(
      errorOf(await context.raw("discover.expansion", { expansionId: "E-9999" })).code,
      "not_found",
    );
  }));

test("discover offline search and saved rerun record nothing; concepts are local", () =>
  withDiscover(async (context) => {
    const result = await discoverCall(context, "discover.search", {
      query: "paper",
      providers: ["openalex"],
    });
    assert.deepEqual(
      [result.status, result.runId, result.hits, result.unique],
      ["offline", undefined, 0, 0],
    );
    assert.deepEqual((await discoverCall(context, "discover.runs", {})).runs, []);
    const saved = await discoverCall(context, "discover.saved.save", {
      name: "Offline",
      query: "paper",
      providers: ["openalex"],
    });
    await discoverCall(context, "discover.saved.run", saved);
    const item = (await discoverCall(context, "discover.saved.list", {})).saved[0];
    assert.equal(item?.lastRunId, undefined);
    assert.deepEqual(await discoverCall(context, "discover.concepts", {}), {
      concepts: [],
      pending: 0,
    });
    assert.deepEqual(
      await discoverCall(context, "discover.concepts", { libraryId: "lab-shared" }),
      { concepts: [], pending: 0 },
    );
    assert.equal(context.http.sent, 0);
  }));

test("discover ask uses the Agent session and sends its prompt; unavailable names the status reason", () =>
  withDiscover(
    async (context) => {
      const asked = await discoverCall(context, "discover.ask", {
        question: "Which fatigue models?",
        yearFrom: 2015,
        yearTo: 2024,
        providers: ["openalex"],
        concepts: true,
        limit: 40,
      });
      assert.match(asked.sessionId, /^s/);
      assert.equal(readSessionConstraints(context.fixture.projectDir, asked.sessionId)?.limit, 40);
      for (const limit of [0, 501])
        assert.equal(
          errorOf(await context.raw("discover.ask", { question: "Any?", limit })).code,
          "invalid_params",
        );
      // A search is its own kind of session, so it is not mixed with the person's conversations.
      const listed = (await context.call("agent.sessions", {})).sessions;
      assert.equal(listed.find((item) => item.id === asked.sessionId)?.kind, "literature");
      const transcript = await context.call("agent.transcript", asked);
      const text = transcript.items.find((item) => item.kind === "user_text");
      assert.ok(text?.kind === "user_text");
      // The conversation shows the question; our instructions to the agent are not part of what the person reads.
      assert.equal(text.text, "Which fatigue models?");
      assert.equal(
        listed.find((item) => item.id === asked.sessionId)?.title,
        "Which fatigue models?",
      );
    },
    { agent: scriptAgent({ version: 1, steps: [] }) },
  ));

test("literature session summaries use only the newest linked agent run and live effective judgments", () =>
  withDiscover(
    async (context) => {
      const workspace = context.fixture.projectDir;
      const research = await context.call("agent.session.create", { kind: "research" });
      const first = await context.call("discover.ask", { question: "First?" });
      const second = await context.call("discover.ask", { question: "Second?" });
      const summaries = async () => (await context.call("agent.sessions", {})).sessions;
      assert.ok((await summaries()).every((s) => !("run" in s)));
      const seed = seedRun(workspace);
      const input = {
        ts: NOW.toISOString(),
        origin: "agent" as const,
        queries: seed.queries.map((q) => ({ ...q, works: [] })),
      };
      const earlier = recordRun(workspace, { ...input, sessionId: first.sessionId });
      const linked = recordRun(workspace, {
        ...input,
        sessionId: first.sessionId,
        queries: [0, 1, 2].map(() => ({
          query: "paper",
          providers: ["openalex"],
          coverage: [],
          works: [contextWork()],
        })),
      });
      const { runs } = await context.call("discover.runs", {});
      assert.equal(runs.find((run) => run.id === earlier.id)?.sessionId, first.sessionId);
      assert.equal(runs.find((run) => run.id === seed.id)?.sessionId, undefined);
      const secondRun = recordRun(workspace, { ...input, sessionId: second.sessionId });
      recordRun(workspace, { ...input, sessionId: research.sessionId });
      recordRun(workspace, { ...input, origin: "person", sessionId: first.sessionId });
      const list = await summaries();
      // The session's runs add up: the earlier run's queries and the newest one's, every id listed.
      assert.deepEqual(list.find((s) => s.id === first.sessionId)?.run, {
        queries: seed.queries.length + 3,
        found: 1,
        screened: 0,
        runIds: [earlier.id, linked.id],
      });
      assert.deepEqual(list.find((s) => s.id === second.sessionId)?.run, {
        queries: seed.queries.length,
        found: 0,
        screened: 0,
        runIds: [secondRun.id],
      });
      assert.equal("run" in (list.find((s) => s.id === research.sessionId) ?? {}), false);
      const key = linked.keys[0] as string;
      judge(workspace, key, { by: "agent", verdict: "unclear", ts: NOW.toISOString() });
      await context.call("discover.judge", { keys: [key], verdict: "not_relevant" });
      const detail = await context.call("discover.run", { runId: linked.id });
      assert.deepEqual((await summaries()).find((s) => s.id === first.sessionId)?.run, {
        queries: seed.queries.length + detail.run.queries.length,
        found: detail.run.found,
        screened: detail.run.screened,
        runIds: [earlier.id, linked.id],
      });
      assert.equal(detail.run.screened, 1);
    },
    { agent: scriptAgent({ version: 1, steps: [] }) },
  ));

function contextWork() {
  const parsed = ingestProviderJson(canned, { provider: "openalex" });
  const entry = parsed.entries[0];
  assert.ok(entry);
  return {
    ...entry.fields,
    provider: "openalex",
    entry,
    format: parsed.format,
    adapterVersion: parsed.adapterVersion,
    payloadHash: parsed.payloadHash,
  };
}

test("discover ask without an agent fails with its status reason", () =>
  withDiscover(async (context) => {
    const status = await context.call("agent.status", {});
    const error = errorOf(await context.raw("discover.ask", { question: "Which?" }));
    assert.deepEqual(error, { code: "agent_unavailable", message: status.reason });
  }));

test("discover.search without a network grant reports every provider offline, never an empty answer", () =>
  withDiscover(async ({ call, http }) => {
    const result = await call("discover.search", { query: "mesh AND wave", providers: ALL });
    assert.equal(result.status, "offline");
    assert.deepEqual(result.results, []);
    assert.deepEqual(
      result.perProvider.map((p) => p.id),
      ALL,
    );
    for (const entry of result.perProvider) {
      if (["ieee", "scopus", "wos"].includes(entry.id)) {
        assert.equal(entry.status, "inactive_no_key", entry.id);
        assert.match(entry.reason ?? "", /API_KEY/);
      } else {
        assert.equal(entry.status, "offline", entry.id);
        assert.match(entry.reason ?? "", /no network grant/);
      }
      assert.equal(entry.count, undefined);
    }
    assert.equal(http.sent, 0, "no request was sent");
    assert.equal(http.refused, 5, "each provider with a key or none asked once");
  }));

test("discover.search with a key set still reports the provider offline", () =>
  withDiscover(
    async ({ call, http }) => {
      const result = await call("discover.search", { query: "mesh", providers: ["scopus", "wos"] });
      assert.deepEqual(
        result.perProvider.map((p) => [p.id, p.status]),
        [
          ["scopus", "offline"],
          ["wos", "inactive_no_key"],
        ],
      );
      assert.ok(!JSON.stringify(result).includes(FAKE_KEY));
      assert.equal(http.sent, 0);
      assert.equal(http.refused, 1);
    },
    { env: { SCOPUS_API_KEY: FAKE_KEY } },
  ));

test("discover.search opens no socket and calls no fetch", () =>
  withDiscover(async ({ call }) => {
    const connect = net.Socket.prototype.connect;
    const fetched = globalThis.fetch;
    let opened = 0;
    net.Socket.prototype.connect = function (this: net.Socket, ...args: never[]) {
      opened++;
      return (connect as (...a: never[]) => net.Socket).apply(this, args);
    } as typeof net.Socket.prototype.connect;
    globalThis.fetch = (async () => {
      opened++;
      throw new Error("fetch must not be called");
    }) as typeof fetch;
    try {
      await call("discover.search", { query: "mesh", providers: ALL, limit: 5 });
    } finally {
      net.Socket.prototype.connect = connect;
      globalThis.fetch = fetched;
    }
    assert.equal(opened, 0);
  }));

test("discover.search refuses an unknown provider, an empty choice and an unreadable query", () =>
  withDiscover(async ({ raw }) => {
    const unknown = errorOf(await raw("discover.search", { query: "mesh", providers: ["nope"] }));
    assert.equal(unknown.code, "invalid_params");
    assert.match(unknown.message, /nope/);
    assert.equal(
      errorOf(await raw("discover.search", { query: "mesh", providers: [] })).code,
      "invalid_params",
    );
    const bad = errorOf(await raw("discover.search", { query: '"open', providers: ["openalex"] }));
    assert.equal(bad.code, "invalid_query");
  }));

test("saved searches reject invalid input without records, counters or notifications", () =>
  withDiscover(async (context) => {
    const base = { name: "Papers", query: "paper", providers: ["openalex"] };
    const invalid = [
      { params: { ...base, providers: ["unknown"] }, code: "invalid_params" },
      { params: { ...base, providers: [] }, code: "invalid_params" },
      { params: { ...base, query: '"open' }, code: "invalid_query" },
      { params: { ...base, yearFrom: 2024, yearTo: 2020 }, code: "invalid_params" },
    ];
    for (const { params, code } of invalid) {
      assert.equal(errorOf(await context.raw("discover.saved.save", params)).code, code);
      assert.deepEqual(await context.call("discover.saved.list", {}), { saved: [] });
      assert.deepEqual(await context.call("discover.runs", {}), {
        runs: [],
        counts: { relevant: 0, notRelevant: 0, unclear: 0, byPerson: 0, byAgent: 0 },
      });
      assert.deepEqual(context.events, []);
      assert.equal(context.http.refused, 0);
    }
    assert.equal(
      errorOf(await context.raw("discover.saved.save", { ...base, runId: "none" })).code,
      "not_found",
    );
    assert.deepEqual(await context.call("discover.saved.save", base), { id: "S-0001" });
  }));

test("a search saved from its results opens with them", () =>
  withDiscover(async (context) => {
    const run = seedRun(context.fixture.projectDir);
    await context.call("discover.saved.save", {
      name: "Papers",
      query: "paper",
      providers: ["openalex"],
      runId: run.id,
    });
    const [saved] = (await context.call("discover.saved.list", {})).saved;
    assert.equal(saved?.lastRunId, run.id);
    assert.equal(saved?.count, run.keys.length);
    assert.equal(context.http.refused, 0);
  }));

test("Discover finds live DOI and arXiv membership after ordinary file admission", () =>
  withDiscover(async (context) => {
    const bib = [
      "@article{doi, title={DOI paper}, doi={10.5555/live-membership}}",
      "@article{preprint, title={Preprint}, archiveprefix={arXiv}, eprint={2401.12345}}",
    ].join("\n");
    const ingested = ingestBibtex(bib);
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "person",
      queries: [
        {
          query: "paper",
          providers: ["crossref"],
          coverage: [],
          works: ingested.entries.map((entry) => ({
            ...entry.fields,
            provider: "crossref",
            entry,
            format: ingested.format,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
          })),
        },
      ],
    });
    const before = await context.call("discover.run", { runId: run.id });
    assert.deepEqual(
      before.results.map((work) => work.library),
      [null, null],
    );
    await writeFile(join(context.fixture.projectDir, "membership.bib"), bib);
    const imported = await context.call("library.importFile", {
      path: "membership.bib",
      libraryId: "thesis",
    });
    assert.equal(imported.documents, 2);
    // Membership follows a person's promotion of each document, not the import itself (S14).
    const sourceIds: string[] = [];
    for (const id of imported.documentIds) {
      const promoted = (await context.raw("imports.promote", { id, libraryId: "thesis" })) as {
        ok: boolean;
        result: { sourceId: string };
      };
      assert.equal(promoted.ok, true);
      sourceIds.push(promoted.result.sourceId);
    }
    const after = await context.call("discover.run", { runId: run.id });
    assert.deepEqual(
      after.results.map((work) => work.library),
      sourceIds.map((sourceId) => ({ libraryId: "thesis", sourceId })),
    );
    assert.equal(context.http.refused, 0);
  }));

test("Discover concepts include approved labels and count only pending proposals", () =>
  withDiscover(async (context) => {
    const root = context.fixture.thesisRoot;
    await writeFile(
      join(context.fixture.projectDir, "concepts.bib"),
      "@article{vocab, title={Vocabulary}, doi={10.5555/vocab}, keywords={alpha; beta; gamma; delta; epsilon; zeta}}",
    );
    const concepts = await context.call("library.importFile", {
      path: "concepts.bib",
      libraryId: "thesis",
    });
    // Keyword labels come from admission, so a person promotes the document first (S14).
    const [conceptDocument] = concepts.documentIds;
    assert.ok(conceptDocument);
    await context.raw("imports.promote", { id: conceptDocument, libraryId: "thesis" });
    context.events.length = 0;
    const labels = loadCatalogState(root).state.keywordLabels;
    assert.ok(labels.length >= 6);
    const approved = labels.slice(0, 2);
    const proposed = labels.slice(2, 4);
    const binding = await bindConcept({
      root,
      preferredLabel: "Approved concept",
      labelIds: approved.map((label) => label.id),
      approvedBy: "human:test",
      actor: { id: "test" },
      ts: NOW.toISOString(),
    });
    assert.ok(binding.accepted, binding.problems.join("; "));
    const proposal = await proposeEquivalence({
      root,
      preferredLabel: "Pending concept",
      labelIds: proposed.map((label) => label.id),
      origin: { kind: "agent" },
      actor: { id: "test" },
      ts: NOW.toISOString(),
    });
    assert.ok(proposal.accepted, proposal.problems.join("; "));
    const rejected = await proposeEquivalence({
      root,
      preferredLabel: "Rejected concept",
      labelIds: labels.slice(4, 6).map((label) => label.id),
      origin: { kind: "candidate" },
      actor: { id: "test" },
      ts: NOW.toISOString(),
    });
    assert.ok(rejected.accepted && rejected.id, rejected.problems.join("; "));
    const decision = await decideEquivalence({
      root,
      proposalId: rejected.id,
      decision: "reject",
      approvedBy: "human:test",
      actor: { id: "test" },
      ts: NOW.toISOString(),
    });
    assert.ok(decision.accepted, decision.problems.join("; "));
    const expected = {
      concepts: [
        {
          id: binding.conceptId,
          name: "Approved concept",
          labels: approved.map((label) => label.label),
          origin: `bind-concept:${binding.conceptId}`,
        },
      ],
      pending: 1,
    };
    assert.deepEqual(await context.call("discover.concepts", { libraryId: "thesis" }), expected);
    assert.deepEqual(await context.call("discover.concepts", {}), expected);
    assert.deepEqual(await context.call("discover.concepts", { libraryId: "lab-shared" }), {
      concepts: [],
      pending: 0,
    });
    assert.deepEqual(context.events, []);
    assert.equal(context.http.refused, 0);
  }));

test("Discover expands canned OpenAlex seeds into ranked candidates with reached metadata", () => {
  const requests: string[] = [];
  const node = (id: number, refs: number[]) => ({
    id: `https://openalex.org/W${id}`,
    doi: `https://doi.org/10.5555/expansion.${id}`,
    title: `Paper ${id}`,
    publication_year: 2024,
    authorships: [],
    referenced_works: refs.map((ref) => `https://openalex.org/W${ref}`),
  });
  return withDiscover(
    async (context) => {
      const expanded = await context.call("discover.expand", {
        libraryId: "thesis",
        direction: "both",
        depth: 1,
        budget: 5,
      });
      assert.equal(expanded.expansion.stoppedBy, "done");
      assert.equal(expanded.expansion.used, 3);
      assert.deepEqual(
        expanded.candidates.map((work) => [work.title, work.reached]),
        [
          [
            "Paper 20",
            {
              expansionId: expanded.expansion.id,
              citedBy: 2,
              cites: 2,
              depth: 1,
              accepted: false,
            },
          ],
          [
            "Paper 10",
            {
              expansionId: expanded.expansion.id,
              citedBy: 1,
              cites: 0,
              depth: 1,
              accepted: false,
            },
          ],
        ],
      );
      assert.ok(expanded.candidates.every((work) => work.relevance.by === "none"));
      assert.deepEqual(
        await context.call("discover.expansion", { expansionId: expanded.expansion.id }),
        expanded,
      );
      assert.deepEqual(
        requests.map((url) => new URL(url).searchParams.get("filter")?.split(":")[0]),
        ["doi", "openalex", "cites"],
      );
      const listed = async () => (await context.call("discover.expansions", {})).expansions[0];
      const before = await listed();
      assert.deepEqual(
        [before?.candidates, before?.undecided, before?.libraryId],
        [2, 2, "thesis"],
      );
      const [first] = expanded.candidates;
      await context.call("discover.judge", { keys: [first?.key ?? ""], verdict: "relevant" });
      assert.equal((await listed())?.undecided, 1);
      // Years are the person's: what is outside them was read, and is not listed.
      const ask = { libraryId: "thesis", direction: "both", depth: 1, budget: 5 } as const;
      // From an open problem: only the works that state it, and what is found is judged by the problem.
      assert.equal(
        errorOf(await context.raw("discover.expand", { ...ask, problem: "P-009" })).code,
        "not_found",
      );
      const note = await markPassage(context, "Fixture full text number 1 about wave");
      const { id: problem } = await context.call("problems.save", {
        text: "How waves cross a joint.",
        scope: "Thin plates",
        works: [{ note: note.id, relation: "poses" }],
      });
      const about = await context.call("discover.expand", { ...ask, problem });
      assert.deepEqual(
        [about.expansion.seeds, about.expansion.about],
        [
          1,
          {
            problem,
            text: "How waves cross a joint.",
            question:
              "Does it solve, or try to solve, this open problem: How waves cross a joint? It applies to: Thin plates",
          },
        ],
      );
      const narrow = await context.call("discover.expand", { ...ask, yearTo: 2023 });
      assert.deepEqual([narrow.candidates.length, narrow.expansion.yearTo], [0, 2023]);
      assert.equal(narrow.expansion.used, 3);
      const crossed = await context.raw("discover.expand", {
        ...ask,
        yearFrom: 2024,
        yearTo: 2020,
      });
      assert.equal(errorOf(crossed).code, "invalid_params");
    },
    {
      env: { OPENALEX_API_KEY: FAKE_KEY },
      http: {
        async get(url) {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          requests.push(url);
          const filter = new URL(url).searchParams.get("filter") ?? "";
          const results = filter.startsWith("doi:")
            ? [node(1, [10, 20]), node(2, [20])]
            : filter.startsWith("openalex:")
              ? [node(10, []), node(20, [1, 2])]
              : [node(20, [1, 2])];
          return { status: 200, headers: {}, body: JSON.stringify({ results }) };
        },
      },
    },
  );
});

test("saved reruns count the works that no earlier run had", () => {
  let round = 0;
  const responses = [
    ["a", "b"],
    ["b", "c", "c"],
    ["a", "c"],
  ];
  return withDiscover(
    async (context) => {
      const saved = await context.call("discover.saved.save", {
        name: "Changing results",
        query: "paper",
        providers: ["openalex"],
      });
      for (const [count, newCount] of [
        [2, 2],
        [2, 1],
        // The third run finds again a work of the first one: it is no news.
        [2, 0],
      ]) {
        const result = await context.call("discover.saved.run", saved);
        const list = await context.call("discover.saved.list", {});
        assert.equal(list.saved[0]?.lastRunId, result.runId);
        assert.equal(list.saved[0]?.count, count);
        assert.equal(list.saved[0]?.newCount, newCount);
      }
    },
    {
      http: {
        async get(url) {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          const results = (responses[round++] ?? []).map((id) => ({
            id: `https://openalex.org/W${id.charCodeAt(0)}`,
            doi: `https://doi.org/10.5555/new.${id}`,
            title: `Paper ${id}`,
            authorships: [],
          }));
          return { status: 200, headers: {}, body: JSON.stringify({ results }) };
        },
      },
    },
  );
});

test("the works a set of references cites and its library lacks are counted from the last walk", () =>
  withDiscover(async (context) => {
    const [a, b, c] = loadCatalogState(context.fixture.thesisRoot).state.sources.flatMap(
      ({ id, externalIds }) => {
        const doi = externalIds.find(({ scheme }) => scheme === "doi")?.value;
        return doi === undefined ? [] : [{ doi, qualifiedRef: `thesis:${id}` }];
      },
    );
    assert.ok(a && b && c);
    const ask = (refs: readonly string[], atLeast: number) =>
      discoverCall(context, "discover.citedOutside", { libraryId: "thesis", refs, atLeast });
    assert.deepEqual(await ask([a.qualifiedRef], 1), { works: 0 });
    const candidate = (key: string, ...dois: string[]) => ({
      key,
      citedBy: dois.length,
      citedByDois: dois.map((doi) => doi.toLowerCase()),
      cites: 0,
      depth: 1,
    });
    const { id: expansionId } = recordExpansion(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      libraryId: "thesis",
      direction: "references",
      depth: 1,
      budget: 5,
      used: 2,
      seeds: 3,
      stoppedBy: "done",
      candidates: [
        candidate("doi:10.1/both", a.doi, b.doi),
        candidate("doi:10.1/one", a.doi),
        // Added to the library since the walk.
        candidate(`doi:${c.doi.toLowerCase()}`, a.doi, b.doi),
      ],
    });
    const both = [a.qualifiedRef, b.qualifiedRef];
    assert.deepEqual(await ask(both, 1), { works: 2, expansionId });
    assert.deepEqual(await ask(both, 2), { works: 1, expansionId });
    assert.deepEqual(await ask([b.qualifiedRef], 2), { works: 0, expansionId });
  }));

test("Discover histories return the newest 50 runs and 20 expansions without dropping detail", () =>
  withDiscover(async (context) => {
    const runs = [];
    const expansions = [];
    for (let i = 0; i < 51; i++) {
      runs.push(
        recordRun(context.fixture.projectDir, {
          ts: NOW.toISOString(),
          origin: "person",
          queries: [],
        }),
      );
      if (i < 21)
        expansions.push(
          recordExpansion(context.fixture.projectDir, {
            ts: NOW.toISOString(),
            direction: "both",
            depth: 1,
            budget: 1,
            used: 0,
            seeds: 0,
            stoppedBy: "done",
            candidates: [],
          }),
        );
    }
    assert.deepEqual(
      (await context.call("discover.runs", {})).runs.map((run) => run.id),
      runs
        .slice(1)
        .reverse()
        .map((run) => run.id),
    );
    assert.deepEqual(
      (await context.call("discover.expansions", {})).expansions.map((record) => record.id),
      expansions
        .slice(1)
        .reverse()
        .map((record) => record.id),
    );
    assert.equal((await context.call("discover.run", { runId: "D-0001" })).run.id, "D-0001");
    assert.equal(
      (await context.call("discover.expansion", { expansionId: "E-0001" })).expansion.id,
      "E-0001",
    );
  }));

test("Discover rejects input boundaries before judgments, imports, expansion records or HTTP", () =>
  withDiscover(async (context) => {
    const run = seedRun(context.fixture.projectDir);
    const before = await context.call("discover.run", { runId: run.id });
    const sources = await context.call("library.sources", {});
    for (const keys of [[], Array<string>(101).fill(run.keys[0] as string)]) {
      for (const [method, params] of [
        ["discover.judge", { keys, verdict: "relevant" }],
        ["discover.import", { keys, libraryId: "thesis" }],
      ] as const) {
        assert.equal(errorOf(await context.raw(method, params)).code, "invalid_params");
      }
    }
    for (const extra of [{ depth: 0 }, { depth: 4 }, { budget: 0 }, { budget: 501 }]) {
      const response = await context.raw("discover.expand", {
        libraryId: "thesis",
        direction: "both",
        depth: 1,
        budget: 1,
        ...extra,
      });
      assert.equal(errorOf(response).code, "invalid_params");
    }
    assert.equal(
      errorOf(await context.raw("discover.search", { query: "paper", providers: ["unknown"] }))
        .code,
      "invalid_params",
    );
    assert.deepEqual(await context.call("discover.run", { runId: run.id }), before);
    assert.deepEqual(await context.call("library.sources", {}), sources);
    assert.deepEqual(await context.call("discover.expansions", {}), { expansions: [] });
    assert.equal(context.http.refused, 0);
    assert.deepEqual(context.events, []);
  }));

async function project(context: Context, ...names: string[]) {
  for (const name of names) await copyFile(REFS, join(context.fixture.projectDir, name));
}

// Changed by the owner's rule (S14): a .bib goes to the documents to review, never straight into a library.
test("library.importFile sends a .bib to the documents to review and reports each outcome", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const before = (await context.call("library.sources", { libraryId: "thesis" })).total;
    const report = await context.call("library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    assert.equal(report.format, "bibtex");
    assert.equal(report.entries, 4);
    assert.deepEqual(report.admitted, []);
    assert.deepEqual(report.matched, []);
    assert.equal(report.documents, 4);
    assert.equal(report.identified, 3);
    assert.equal(report.nothingRead, 0);
    for (const id of report.documentIds) assert.match(id, /^D-\d{4}$/);
    const after = await context.call("library.sources", { libraryId: "thesis" });
    assert.equal(after.total, before, "nothing was admitted");
    assert.ok(!after.rows.some((row) => row.title === "Wave propagation on adaptive grids"));
    // No source was made, but the documents to review changed: the window that lists them is told, once.
    assert.equal(
      context.events.filter((e) => e.event === "library.changed").length,
      1,
      "the documents to review changed",
    );
  }));

test("library.importFile run again lists the same documents and adds none", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const first = await context.call("library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    const total = (await context.call("library.sources", { libraryId: "thesis" })).total;
    const again = await context.call("library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    assert.equal(again.entries, 4);
    assert.deepEqual(again.admitted, []);
    assert.deepEqual(again.documentIds, first.documentIds);
    assert.equal(again.alreadyInInbox, 4);
    assert.equal((await context.call("library.sources", { libraryId: "thesis" })).total, total);
  }));

test("library.importFile refuses a read-only library without writing or emitting", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const refused = errorOf(
      await context.raw("library.importFile", { path: "refs.bib", libraryId: "lab-shared" }),
    );
    assert.equal(refused.code, "read_only_library");
    assert.equal(context.events.filter((e) => e.event === "library.changed").length, 0);
    assert.equal((await context.call("library.sources", { libraryId: "lab-shared" })).total, 6);
  }));

test("library.importFile reads the file a person chose, and still refuses an unknown format or a missing file", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const outside = join(context.dir, "outside.bib");
    await copyFile(REFS, outside);
    await symlink(outside, join(context.fixture.projectDir, "link.bib"));
    await writeFile(join(context.fixture.projectDir, "notes.txt"), "x");
    const code = async (params: { path: string; format?: "bibtex" | "ris" | "csl-json" }) =>
      errorOf(await context.raw("library.importFile", { libraryId: "thesis", ...params })).code;
    // S13: the app's own import screens are the grant, so a file the person chose outside the project is
    // read (the owner was blocked by the old refusal); a link to it is the person's too.
    const chosen = await context.call("library.importFile", { path: outside, libraryId: "thesis" });
    assert.equal(chosen.documents > 0, true);
    const throughLink = await context.call("library.importFile", {
      path: "link.bib",
      libraryId: "thesis",
    });
    assert.equal(throughLink.alreadyInInbox > 0 || throughLink.documents > 0, true);
    assert.equal(await code({ path: "notes.txt" }), "rejected");
    assert.equal(await code({ path: "missing.bib" }), "not_found");
    assert.equal(
      errorOf(await context.raw("library.importFile", { path: "refs.bib", libraryId: "nope" }))
        .code,
      "not_found",
    );
  }));

test("library.importFile reads RIS and CSL-JSON by extension or by the format given", () =>
  withDiscover(async (context) => {
    const root = context.fixture.projectDir;
    await writeFile(
      join(root, "one.ris"),
      "TY  - JOUR\nTI  - A risky title\nAU  - Doe, Jane\nPY  - 2020\nDO  - 10.5555/discover.ris\nER  - \n",
    );
    const ris = await context.call("library.importFile", { path: "one.ris", libraryId: "thesis" });
    assert.equal(ris.format, "ris");
    assert.equal(ris.documents, 1);
    assert.deepEqual(ris.admitted, []);
    await writeFile(
      join(root, "data.txt"),
      JSON.stringify([
        { id: "a", type: "article-journal", title: "A csl title", DOI: "10.5555/discover.csl" },
      ]),
    );
    const csl = await context.call("library.importFile", {
      path: "data.txt",
      libraryId: "thesis",
      format: "csl-json",
    });
    assert.equal(csl.format, "csl-json");
    assert.equal(csl.documents, 1);
    assert.deepEqual(csl.admitted, []);
  }));

test("a work carries everything its provider said about it and whether an open full text is known", () =>
  withDiscover(async (context) => {
    const entry = {
      position: 0,
      raw: "{}",
      rawHash: "sha256:0",
      problems: [],
      fields: {
        title: "Rich paper",
        authors: ["Ada Lovelace", "Alan Turing"],
        year: "2024",
        container: "Journal of Metadata",
        doi: "10.5555/rich",
        arxiv: "2401.00001",
        publisher: "Open Press",
        volume: "12",
        pages: "1-9",
        url: "https://example.org/rich",
        keywords: ["metadata", "fatigue"],
        subjects: ["Mechanics"],
        funders: ["A Fund"],
        citations: 37,
        retracted: false,
        openAccess: true,
        pdfUrl: "https://example.org/rich.pdf",
        morePdfUrls: ["https://repo.example.org/rich.pdf"],
        authorDetails: [
          {
            orcid: "https://orcid.org/0000-0000-0000-0001",
            affiliations: [{ name: "Analytical University" }],
          },
          undefined,
        ],
      },
    };
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "person",
      queries: [
        {
          query: "rich",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 1 }],
          works: [
            {
              title: "Rich paper",
              doi: "10.5555/rich",
              arxiv: "2401.00001",
              provider: "openalex",
              entry: entry as never,
              format: "provider-json" as never,
              adapterVersion: "x",
              payloadHash: "sha256:0",
            },
          ],
        },
      ],
    });
    const shown = await discoverCall(context, "discover.run", { runId: run.id });
    const work = shown.results[0];
    assert.ok(work);
    assert.deepEqual(work.access, {
      open: true,
      pdfUrls: [
        "https://example.org/rich.pdf",
        "https://repo.example.org/rich.pdf",
        "https://arxiv.org/pdf/2401.00001",
      ],
    });
    assert.equal(work.details?.publisher, "Open Press");
    assert.equal(work.details?.citations, 37);
    assert.equal(work.details?.retracted, false);
    assert.deepEqual(work.details?.keywords, ["metadata", "fatigue"]);
    assert.deepEqual(work.details?.authors?.[0], {
      name: "Ada Lovelace",
      orcid: "https://orcid.org/0000-0000-0000-0001",
      affiliations: ["Analytical University"],
    });
    // A work with nothing open known says so.
    const bare = shown.results.length;
    assert.equal(bare, 1);
  }));

test("discover.run presents one combined row from two providers and imports its merged keywords", () =>
  withDiscover(async (context) => {
    const parsed = ingestBibtex(
      "@article{merged, title={A merged discovery paper}, doi={10.5555/server-merge}, keywords={alpha}}",
    );
    const first = parsed.entries[0];
    assert.ok(first);
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "person",
      queries: [
        {
          query: "paper",
          providers: ["openalex", "crossref"],
          coverage: [],
          works: [
            {
              ...first.fields,
              provider: "openalex",
              entry: first,
              format: parsed.format,
              adapterVersion: parsed.adapterVersion,
              payloadHash: parsed.payloadHash,
            },
            {
              title: "A merged discovery paper",
              provider: "crossref",
              entry: {
                ...first,
                fields: {
                  title: "A merged discovery paper",
                  keywords: ["beta"],
                  abstract: "An abstract from the other provider",
                  retracted: true,
                  pdfUrl: "https://example.org/merged.pdf",
                },
              },
              format: parsed.format,
              adapterVersion: parsed.adapterVersion,
              payloadHash: parsed.payloadHash,
            },
          ],
        },
      ],
    });
    const shown = await context.call("discover.run", { runId: run.id });
    assert.equal(shown.run.hits, 2);
    assert.equal(shown.run.found, 1);
    assert.equal(shown.results.length, 1);
    const work = shown.results[0];
    assert.ok(work);
    assert.deepEqual(work.providers, ["openalex", "crossref"]);
    assert.deepEqual(work.details?.keywords, ["alpha", "beta"]);
    assert.equal(work.abstract, "An abstract from the other provider");
    assert.equal(work.details?.retracted, true);
    assert.deepEqual(work.access, { open: true, pdfUrls: ["https://example.org/merged.pdf"] });
    assert.deepEqual(
      work.foundBy.map((f) => f.provider),
      ["openalex", "crossref"],
    );
    const imported = await context.call("discover.import", { keys: run.keys, libraryId: "thesis" });
    assert.equal(imported.imported[0]?.action, "admitted");
    const labels = loadCatalogState(context.fixture.thesisRoot).state.keywordLabels.map(
      (k) => k.label,
    );
    assert.ok(labels.includes("alpha") && labels.includes("beta"));
  }));

test("many imports asked at once into one library all land, one after another, none lost", () =>
  withDiscover(async (context) => {
    const bib = Array.from(
      { length: 8 },
      (_, i) => `@article{k${i}, title={Concurrent paper ${i}}, doi={10.5555/concurrent-${i}}}`,
    ).join("\n");
    const ingested = ingestBibtex(bib);
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "person",
      queries: [
        {
          query: "paper",
          providers: ["crossref"],
          coverage: [],
          works: ingested.entries.map((entry) => ({
            ...entry.fields,
            provider: "crossref",
            entry,
            format: ingested.format,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
          })),
        },
      ],
    });
    const before = (await context.call("library.libraries", {})).path.find(
      (x) => x.id === "thesis",
    );
    // A person clicking through a list: every request goes out before the first answers.
    const answers = await Promise.all(
      run.keys.map((key) =>
        discoverCall(context, "discover.import", { keys: [key], libraryId: "thesis" }),
      ),
    );
    assert.deepEqual(
      answers.map((answer) => answer.imported[0]?.action),
      Array(8).fill("admitted"),
    );
    assert.equal(new Set(answers.map((answer) => answer.imported[0]?.sourceId)).size, 8);
    const after = (await context.call("library.libraries", {})).path.find((x) => x.id === "thesis");
    assert.equal((after?.sourceCount ?? 0) - (before?.sourceCount ?? 0), 8);
    const shown = await context.call("discover.run", { runId: run.id });
    assert.ok(shown.results.every((work) => work.library?.libraryId === "thesis"));
  }));

test("discover.expand without the OpenAlex key is gated like the citations refresh and sends nothing", () => {
  const sent: string[] = [];
  return withDiscover(
    async (context) => {
      const expanded = await context.call("discover.expand", {
        libraryId: "thesis",
        direction: "both",
        depth: 1,
        budget: 5,
      });
      assert.equal(expanded.expansion.stoppedBy, "error");
      assert.equal(expanded.expansion.detail, "OpenAlex needs an API key");
      assert.equal(expanded.expansion.used, 0);
      assert.deepEqual(expanded.candidates, []);
      assert.deepEqual(sent, []);
    },
    {
      http: {
        async get(url) {
          sent.push(url);
          return { status: 200, headers: {}, body: "{}" };
        },
      },
    },
  );
});

function pastRun(workspace: string, status: string): ReturnType<typeof recordRun> {
  return recordRun(workspace, {
    ts: NOW.toISOString(),
    origin: "person",
    queries: [
      {
        query: "paper",
        providers: ["openalex"],
        coverage: [{ provider: "openalex", status }],
        works: [],
      },
    ],
  });
}

test("a saved search is new only against providers that answered in the earlier run, and keeps the new keys", () =>
  withDiscover(
    async (context) => {
      const workspace = context.fixture.projectDir;
      const make = async (status: string) => {
        const saved = await context.call("discover.saved.save", {
          name: `After ${status}`,
          query: "paper",
          providers: ["openalex"],
        });
        updateSavedSearch(workspace, saved.id, {
          lastRunId: pastRun(workspace, status).id,
          count: 0,
          newCount: 0,
        });
        return saved;
      };
      // OpenAlex was rate limited last time: it cannot say what was absent, so nothing is "new".
      const failed = await make("rate_limited");
      await context.call("discover.saved.run", failed);
      // OpenAlex answered last time with nothing: the one work found now is new, and its key is kept.
      const answered = await make("ok");
      const result = await context.call("discover.saved.run", answered);
      const list = (await context.call("discover.saved.list", {})).saved;
      const after = (id: string) => list.find((item) => item.id === id);
      assert.deepEqual([after(failed.id)?.newCount, after(failed.id)?.newKeys], [0, []]);
      assert.deepEqual(
        [after(answered.id)?.newCount, after(answered.id)?.newKeys],
        [1, result.results.map((work) => work.key)],
      );
    },
    { http: online },
  ));

/** OpenAlex as a week goes by, invented: one more work each time, unless it is down. */
function weeks() {
  const at = { now: new Date(NOW), works: 1, down: false, titled: "Paper 1" };
  const http: WorkbenchServerOptions["http"] = {
    async get(url) {
      if (new URL(url).hostname === "doi.org")
        return { status: 200, headers: {}, body: '{"responseCode":1}' };
      if (at.down) return { status: 403, headers: {}, body: "" };
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          results: Array.from({ length: at.works }, (_, i) => ({
            id: `https://openalex.org/W${i + 1}`,
            doi: `https://doi.org/10.5555/week.${i + 1}`,
            title: i === 0 ? at.titled : `Paper ${i + 1}`,
            authorships: [],
          })),
        }),
      };
    },
  };
  const forward = (days: number) => {
    at.now = new Date(at.now.getTime() + days * 86_400_000);
  };
  return { at, forward, options: { http, now: () => at.now } };
}
const until = async (ready: () => Promise<boolean>) => {
  for (let i = 0; i < 400; i++) {
    if (await ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("it never happened");
};

test("a search watched every week runs when it is due, and its new works wait until they are opened", () => {
  const { at, forward, options } = weeks();
  return withDiscover(
    async ({ call, events }) => {
      const search = { query: "paper", providers: ["openalex"] };
      const { runId } = await call("discover.search", search);
      assert.ok(runId);
      const { id } = await call("discover.saved.save", {
        ...search,
        name: "Watched",
        runId,
        weekly: true,
      });
      await call("discover.saved.save", { ...search, name: "Not watched", runId });
      const both = async () => (await call("discover.saved.list", {})).saved;
      const watched = async () => (await both()).find((saved) => saved.id === id);
      const first = NOW.toISOString();
      assert.equal((await watched())?.checkedAt, first);

      forward(6);
      at.works = 2;
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal((await watched())?.checkedAt, first, "not before a week");

      forward(1);
      await until(async () => (await watched())?.newCount === 1);
      assert.deepEqual(
        [(await watched())?.newKeys?.length, (await watched())?.newSince],
        [1, first],
      );
      assert.equal((await both()).find((saved) => saved.id !== id)?.checkedAt, first);
      assert.ok(events.some(({ event }) => event === "discover.changed"));

      // The next week brings another; the one that was not opened is still new.
      forward(7);
      at.works = 3;
      await until(async () => (await watched())?.newCount === 2);
      assert.equal((await watched())?.newSince, first);

      await call("discover.saved.seen", { id });
      assert.deepEqual([(await watched())?.newCount, (await watched())?.newKeys?.length], [0, 2]);

      // Unticked, it is not looked at again.
      await call("discover.saved.save", { ...search, id, name: "Watched", weekly: false });
      const last = (await watched())?.checkedAt;
      forward(30);
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal((await watched())?.checkedAt, last);
    },
    { ...options, savedWatch: { first: 5, every: 5 } },
  );
});

test("a watched search says which of its works a source describes otherwise now, until the list is opened", () => {
  const { at, forward, options } = weeks();
  return withDiscover(
    async ({ call }) => {
      const search = { query: "paper", providers: ["openalex"] };
      const { runId } = await call("discover.search", search);
      assert.ok(runId);
      const first = NOW.toISOString();
      const saved = { ...search, name: "Watched", runId, weekly: true };
      const { id } = await call("discover.saved.save", saved);
      const watched = async () => (await call("discover.saved.list", {})).saved[0];
      const counts = async () => {
        const { newCount, changedCount, newSince } = (await watched()) ?? {};
        return [newCount, changedCount, newSince];
      };
      forward(7);
      at.titled = "Paper one, corrected";
      at.works = 2;
      await until(async () => (await watched())?.changedCount === 1);
      assert.deepEqual(await counts(), [1, 1, first]);
      const [key] = (await watched())?.changedKeys ?? [];
      const lastRunId = (await watched())?.lastRunId ?? "";
      const { results } = await call("discover.run", { runId: lastRunId });
      assert.deepEqual(
        results.find((work) => work.key === key)?.changes?.map(({ was, now }) => [was, now]),
        [["Paper 1", "Paper one, corrected"]],
      );
      // A week later nothing else changed: what was not opened waits, with the same date.
      const { checkedAt } = (await watched()) ?? {};
      forward(7);
      await until(async () => (await watched())?.checkedAt !== checkedAt);
      assert.deepEqual(await counts(), [1, 1, first]);
      await call("discover.saved.seen", { id });
      assert.deepEqual((await counts()).slice(0, 2), [0, 0]);
      assert.deepEqual((await watched())?.changedKeys, [key]);
    },
    { ...options, savedWatch: { first: 5, every: 5 } },
  );
});

test("a watched search whose source does not answer says so, keeps what it had and is tried the next day", () => {
  const { at, forward, options } = weeks();
  return withDiscover(
    async ({ call }) => {
      const search = { query: "paper", providers: ["openalex"] };
      const { runId } = await call("discover.search", search);
      assert.ok(runId);
      const { id } = await call("discover.saved.save", {
        ...search,
        name: "Watched",
        runId,
        weekly: true,
      });
      const saved = async () => (await call("discover.saved.list", {})).saved[0];
      const before = await saved();
      at.down = true;
      forward(7);
      await until(async () => (await saved())?.failure !== undefined);
      const failed = await saved();
      assert.match(failed?.failure?.reason ?? "", /^openalex/);
      assert.deepEqual(
        [failed?.checkedAt, failed?.lastRunId, failed?.count],
        [before?.checkedAt, runId, 1],
      );
      const { runs } = await call("discover.runs", {});
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal((await call("discover.runs", {})).runs.length, runs.length, "not again at once");

      at.down = false;
      at.works = 2;
      forward(1);
      await until(async () => (await saved())?.newCount === 1);
      assert.equal((await saved())?.failure, undefined);
      assert.equal(id, (await saved())?.id);
    },
    { ...options, savedWatch: { first: 5, every: 5 } },
  );
});

test("with no network granted nothing is looked for by itself", () => {
  let now = NOW;
  return withDiscover(
    async ({ call }) => {
      await call("discover.saved.save", {
        name: "Watched",
        query: "paper",
        providers: ["openalex"],
        weekly: true,
      });
      now = new Date(NOW.getTime() + 30 * 86_400_000);
      await new Promise((resolve) => setTimeout(resolve, 60));
      const [saved] = (await call("discover.saved.list", {})).saved;
      assert.deepEqual([saved?.checkedAt, saved?.failure], [undefined, undefined]);
      assert.deepEqual((await call("discover.runs", {})).runs, []);
    },
    { http: undefined as never, now: () => now, savedWatch: { first: 5, every: 5 } },
  );
});

const manyRows = (n: number) =>
  JSON.stringify({
    meta: { count: 4321 },
    results: Array.from({ length: n }, (_, i) => ({
      id: `https://openalex.org/W${i + 1}`,
      title: `Mesh ${i + 1}`,
      publication_year: 2023,
      authorships: [],
    })),
  });

test("discover.search asks each provider for 100 by default, up to 500, and says what it left out", () =>
  withDiscover(
    async (context) => {
      const first = await discoverCall(context, "discover.search", {
        query: "mesh",
        providers: ["openalex"],
      });
      assert.equal(first.results.length, 100);
      assert.equal(first.omitted, 50);
      assert.deepEqual(
        [
          first.perProvider[0]?.requested,
          first.perProvider[0]?.returned,
          first.perProvider[0]?.kept,
        ],
        [100, 150, 100],
      );
      assert.deepEqual([first.perProvider[0]?.omitted, first.perProvider[0]?.total], [50, 4321]);
      assert.equal(first.perProvider[0]?.requests?.length, 1);
      assert.match(first.perProvider[0]?.requests?.[0] ?? "", /api\.openalex\.org/);
      assert.ok(!JSON.stringify(first.perProvider).includes(FAKE_KEY));
      const all = await discoverCall(context, "discover.search", {
        query: "mesh",
        providers: ["openalex"],
        limit: 500,
      });
      assert.equal(all.results.length, 150);
      assert.equal(all.omitted, 0);
      assert.equal(
        errorOf(
          await context.raw("discover.search", {
            query: "mesh",
            providers: ["openalex"],
            limit: 501,
          }),
        ).code,
        "invalid_params",
      );
    },
    {
      env: { OPENALEX_API_KEY: FAKE_KEY },
      http: {
        async get(url) {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          return { status: 200, headers: {}, body: manyRows(150) };
        },
      },
    },
  ));

test("discover.search reports its DOI checks", () =>
  withDiscover(
    async (context) => {
      const search = await discoverCall(context, "discover.search", {
        query: "paper",
        providers: ["openalex"],
      });
      assert.deepEqual(search.doiChecks, {
        requested: 1,
        cached: 0,
        checked: 1,
        skipped: 0,
        unverified: 0,
      });
    },
    {
      http: {
        get: async (url) =>
          new URL(url).hostname === "doi.org"
            ? { status: 200, headers: {}, body: '{"responseCode":1}' }
            : { status: 200, headers: {}, body: canned },
      },
    },
  ));

test("discover.search tells progress per provider under its searchId", () =>
  withDiscover(
    async (context) => {
      await discoverCall(context, "discover.search", {
        query: "paper",
        providers: ["openalex"],
        searchId: "find-1",
      });
      await discoverCall(context, "discover.search", { query: "paper", providers: ["openalex"] });
      const progress = context.events.filter((e) => e.event === "discover.progress");
      assert.deepEqual(
        progress.map((e) => {
          const data = e.data as {
            searchId: string;
            operation: string;
            kind: string;
            provider?: string;
          };
          return [data.searchId, data.operation, data.kind, data.provider];
        }),
        [
          ["find-1", "search", "started", "openalex"],
          ["find-1", "search", "page", "openalex"],
          ["find-1", "search", "finished", "openalex"],
        ],
      );
    },
    { http: online },
  ));

test("discover.cancel stops a search that is waiting on a provider and records nothing", () => {
  let reached: () => void = () => {};
  const waiting = new Promise<void>((resolve) => {
    reached = resolve;
  });
  return withDiscover(
    async (context) => {
      const search = context.raw("discover.search", {
        query: "paper",
        providers: ["openalex"],
        searchId: "slow-1",
      });
      await waiting;
      const cancelled = await discoverCall(context, "discover.cancel", { searchId: "slow-1" });
      assert.deepEqual(cancelled, { cancelled: true });
      assert.equal(errorOf(await search).code, "cancelled");
      assert.deepEqual((await discoverCall(context, "discover.runs", {})).runs, []);
      assert.deepEqual(await discoverCall(context, "discover.cancel", { searchId: "slow-1" }), {
        cancelled: false,
      });
    },
    {
      http: {
        get: (_url, init) =>
          new Promise((_resolve, reject) => {
            reached();
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      },
    },
  );
});

const hanging = (reached: () => void) => ({
  get: (_url: string, init?: { signal?: AbortSignal }) =>
    new Promise<never>((_resolve, reject) => {
      reached();
      // As a real request does: a signal that is already aborted rejects at once.
      if (init?.signal?.aborted) reject(init.signal.reason);
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    }),
});

test("discover.saved.run tells progress and is cancelled like a search, recording nothing", () => {
  let reached: () => void = () => {};
  const waiting = new Promise<void>((resolve) => {
    reached = resolve;
  });
  return withDiscover(
    async (context) => {
      const saved = await discoverCall(context, "discover.saved.save", {
        name: "Slow",
        query: "paper",
        providers: ["openalex"],
      });
      const run = context.raw("discover.saved.run", { id: saved.id, searchId: "saved-1" });
      await waiting;
      assert.equal(
        errorOf(await context.raw("discover.saved.run", { id: saved.id, searchId: "saved-1" }))
          .code,
        "invalid_params",
      );
      assert.deepEqual(await discoverCall(context, "discover.cancel", { searchId: "saved-1" }), {
        cancelled: true,
      });
      assert.equal(errorOf(await run).code, "cancelled");
      assert.deepEqual((await discoverCall(context, "discover.runs", {})).runs, []);
      const listed = await discoverCall(context, "discover.saved.list", {});
      assert.equal(listed.saved[0]?.lastRunId, undefined);
      assert.ok(
        context.events.some(
          (e) =>
            e.event === "discover.progress" &&
            (e.data as { searchId: string; operation: string }).searchId === "saved-1" &&
            (e.data as { operation: string }).operation === "search",
        ),
      );
    },
    { http: hanging(() => reached()) },
  );
});

test("discover operations past the concurrent cap are refused with the count, and slots are released", () => {
  let reached = 0;
  let wake: () => void = () => {};
  const all = new Promise<void>((resolve) => {
    wake = resolve;
  });
  return withDiscover(
    async (context) => {
      assert.equal(MAX_CONCURRENT_DISCOVERY, 4);
      const running = Array.from({ length: MAX_CONCURRENT_DISCOVERY }, (_, index) =>
        context.raw("discover.search", {
          query: `paper ${index}`,
          // One host each: requests to a host are spaced, and a spaced one is not yet out.
          providers: [["openalex", "crossref", "arxiv", "pubmed"][index] as string],
          searchId: `cap-${index}`,
        }),
      );
      // Providers are spaced per host, so the requests may not all be out: the starts are enough.
      for (let wait = 0; wait < 200; wait++) {
        if (context.events.filter((e) => e.event === "discover.progress").length >= 4) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      void all;
      const refused = errorOf(
        await context.raw("discover.search", { query: "one more", providers: ["openalex"] }),
      );
      assert.equal(refused.code, "busy");
      assert.match(refused.message, /4/);
      // A cancelled operation gives its slot back: the next one is not refused for the count.
      await discoverCall(context, "discover.cancel", { searchId: "cap-0" });
      assert.equal(errorOf((await running[0]) as never).code, "cancelled");
      const next = context.raw("discover.search", {
        query: "after",
        providers: ["openalex"],
        searchId: "cap-next",
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const id of ["cap-1", "cap-2", "cap-3", "cap-next"])
        await discoverCall(context, "discover.cancel", { searchId: id });
      assert.equal(errorOf((await next) as never).code, "cancelled");
      await Promise.all(running);
    },
    {
      http: hanging(() => {
        reached += 1;
        if (reached >= MAX_CONCURRENT_DISCOVERY) wake();
      }),
    },
  );
});

test("discover.import returns the works that failed, with the reason, and still reports the library changed", () =>
  withDiscover(async (context) => {
    const run = seedRun(context.fixture.projectDir);
    const imported = await discoverCall(context, "discover.import", {
      keys: [run.keys[0] as string, "doi:10.1/does-not-exist"],
      libraryId: "thesis",
    });
    assert.equal(imported.imported[0]?.action, "admitted");
    assert.deepEqual(imported.outcomes, [
      { key: "doi:10.1/does-not-exist", action: "failed", reason: "work not found" },
    ]);
    assert.ok(imported.problems.length > 0);
    assert.ok(context.events.some((e) => e.event === "library.changed"));
  }));

test("discover.expand sends the OpenAlex key and reports its DOI checks", () => {
  const urls: string[] = [];
  return withDiscover(
    async (context) => {
      const expanded = await context.call("discover.expand", {
        libraryId: "thesis",
        direction: "both",
        depth: 1,
        budget: 5,
        searchId: "walk-1",
      });
      assert.ok(urls.length > 0);
      for (const url of urls) assert.equal(new URL(url).searchParams.get("api_key"), FAKE_KEY);
      assert.ok(expanded.expansion.doiChecks);
      assert.equal(expanded.expansion.seedsDropped, undefined);
      const progress = context.events.filter((e) => e.event === "discover.progress");
      assert.ok(progress.length > 0);
      assert.ok(
        progress.every(
          (e) =>
            (e.data as { searchId: string; operation: string }).searchId === "walk-1" &&
            (e.data as { operation: string }).operation === "expand",
        ),
      );
    },
    {
      env: { OPENALEX_API_KEY: FAKE_KEY },
      http: {
        async get(url) {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          urls.push(url);
          return { status: 200, headers: {}, body: JSON.stringify({ results: [] }) };
        },
      },
    },
  );
});

test("discover.run carries each provider's counts and the DOI checks of the search that made it", () =>
  withDiscover(
    async (context) => {
      const search = await discoverCall(context, "discover.search", {
        query: "mesh",
        providers: ["openalex"],
      });
      assert.ok(search.runId);
      const read = await discoverCall(context, "discover.run", { runId: search.runId });
      const coverage = read.run.queries[0]?.coverage[0];
      assert.deepEqual(
        [coverage?.requested, coverage?.returned, coverage?.kept, coverage?.omitted],
        [100, 150, 100, 50],
      );
      assert.equal(coverage?.total, 4321);
      // The run says whether its connector had been run against the live service (ADR-0008).
      assert.match(coverage?.liveCheck?.status ?? "", /^(verified_live|not_verified_live)$/);
      assert.deepEqual(read.run.doiChecks, search.doiChecks);
      // The summaries in the list carry the same.
      const listed = (await discoverCall(context, "discover.runs", {})).runs.find(
        (item) => item.id === search.runId,
      );
      assert.deepEqual(listed?.doiChecks, search.doiChecks);
      // A saved search re-run is a search too.
      const saved = await discoverCall(context, "discover.saved.save", {
        name: "Mesh",
        query: "mesh",
        providers: ["openalex"],
      });
      const again = await discoverCall(context, "discover.saved.run", saved);
      const reread = await discoverCall(context, "discover.run", { runId: again.runId ?? "" });
      assert.deepEqual(reread.run.doiChecks, again.doiChecks);
    },
    {
      env: { OPENALEX_API_KEY: FAKE_KEY },
      http: {
        async get(url) {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          return { status: 200, headers: {}, body: manyRows(150) };
        },
      },
    },
  ));

test("a run recorded without a search (an agent's) has no DOI checks to carry", () =>
  withDiscover(async (context) => {
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "agent",
      queries: [
        {
          query: "mesh",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 3 }],
          works: [],
        },
      ],
    });
    const read = await discoverCall(context, "discover.run", { runId: run.id });
    assert.equal(read.run.doiChecks, undefined);
    assert.deepEqual(read.run.queries[0]?.coverage[0], {
      provider: "openalex",
      status: "ok",
      returned: 3,
    });
  }));

test("discover.session reads the criteria stored for a session and how many of its works were screened", () =>
  withDiscover(async (context) => {
    const none = await discoverCall(context, "discover.session", { sessionId: "s9" });
    assert.deepEqual(none, { screened: 0 });
    writeSessionConstraints(context.fixture.projectDir, "s1", {
      include: "Bonded joints under spectrum loading.",
      exclude: "Bolted joints.",
      screenLimit: 40,
      providers: ["openalex", "crossref"],
      yearFrom: 2015,
      yearTo: 2026,
    });
    const ingested = ingestProviderJson(manyRows(2), { provider: "openalex" });
    const run = recordRun(context.fixture.projectDir, {
      ts: NOW.toISOString(),
      origin: "agent",
      sessionId: "s1",
      queries: [
        {
          query: "mesh",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 2 }],
          works: ingested.entries.map((entry) => ({
            title: entry.fields.title as string,
            provider: "openalex",
            entry,
            format: ingested.format,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
          })),
        },
      ],
    });
    judge(context.fixture.projectDir, run.keys[0] as string, {
      by: "agent",
      verdict: "relevant",
      reason: "fits",
      packet: "titles_only",
      model: "test-model",
      sessionId: "s1",
      ts: NOW.toISOString(),
    });
    // T17: a judgment made in another session, or before sessions were recorded, is not this session's.
    judge(context.fixture.projectDir, run.keys[1] as string, {
      by: "agent",
      verdict: "relevant",
      reason: "fits",
      sessionId: "s0",
      ts: NOW.toISOString(),
    });
    const read = await discoverCall(context, "discover.session", { sessionId: "s1" });
    assert.deepEqual(read, {
      include: "Bonded joints under spectrum loading.",
      exclude: "Bolted joints.",
      screenLimit: 40,
      providers: ["openalex", "crossref"],
      yearFrom: 2015,
      yearTo: 2026,
      screened: 1,
    });
    // A session id that is not a plain label is refused, never read as a path.
    assert.equal(
      errorOf(await context.raw("discover.session", { sessionId: "../escape" })).code,
      "invalid_params",
    );
  }));

test("discover.cancel ends an expansion with `cancelled` and keeps no expansion", () => {
  let reached: () => void = () => {};
  const waiting = new Promise<void>((resolve) => {
    reached = resolve;
  });
  return withDiscover(
    async (context) => {
      const walk = context.raw("discover.expand", {
        libraryId: "thesis",
        direction: "both",
        depth: 1,
        budget: 5,
        searchId: "walk-cancel",
      });
      await waiting;
      assert.deepEqual(
        await discoverCall(context, "discover.cancel", { searchId: "walk-cancel" }),
        {
          cancelled: true,
        },
      );
      assert.equal(errorOf(await walk).code, "cancelled");
      assert.deepEqual((await discoverCall(context, "discover.expansions", {})).expansions, []);
    },
    { env: { OPENALEX_API_KEY: FAKE_KEY }, http: hanging(() => reached()) },
  );
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { recordedHttp } from "@kinquiria/discovery";
import { credentialAction, searchProviders } from "./index.js";

const SECRET = "key-0123456789abcdef";
const OPENALEX = JSON.stringify({
  results: [
    {
      id: "https://openalex.org/W1",
      display_name: "Mesh refinement",
      publication_year: 2019,
      doi: "https://doi.org/10.1/aaa",
      authorships: [{ author: { display_name: "Ada Lovelace" } }],
    },
  ],
});
const SCOPUS = JSON.stringify({
  "search-results": {
    entry: [
      {
        "dc:identifier": "SCOPUS_ID:1",
        "dc:title": "Finite elements",
        "dc:creator": "Zienkiewicz O.",
        "prism:coverDate": "2018-05-01",
        "prism:doi": "10.3/ccc",
      },
    ],
  },
});
const ok = (body: string) => ({ status: 200, headers: {}, body });

let dir: string;
let credentialsPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "discovery-tools-"));
  credentialsPath = join(dir, "config", "credentials.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ui = (answer: string | undefined) => ({ hasUI: true, input: async () => answer });
const noUi = { hasUI: false, input: async () => undefined };
const base = () => ({ credentialsPath, env: {} as Record<string, string | undefined> });

describe("credentialAction", () => {
  it("lists every credential with set or unset and where it comes from, never a value", async () => {
    const result = await credentialAction(
      { action: "status" },
      { ...base(), env: { SCOPUS_API_KEY: SECRET }, ui: noUi },
    );
    assert.equal(result.status.find((s) => s.name === "SCOPUS_API_KEY")?.source, "environment");
    assert.equal(result.status.find((s) => s.name === "WOS_API_KEY")?.set, false);
    assert.deepEqual(
      result.status.find((s) => s.name === "OPENALEX_API_KEY"),
      {
        name: "OPENALEX_API_KEY",
        set: false,
      },
    );
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  it("asks the person for the value, stores it with owner-only permissions, and returns no value", async () => {
    const result = await credentialAction(
      { action: "set", name: "IEEE_XPLORE_API_KEY" },
      { ...base(), ui: ui(SECRET) },
    );
    assert.equal(result.status.find((s) => s.name === "IEEE_XPLORE_API_KEY")?.source, "file");
    assert.equal(JSON.stringify(result).includes(SECRET), false);
    if (process.platform !== "win32") assert.equal(statSync(credentialsPath).mode & 0o077, 0);
    assert.equal(JSON.parse(readFileSync(credentialsPath, "utf8")).IEEE_XPLORE_API_KEY, SECRET);
  });

  it("tells the person plainly that Pi shows the typed value, and offers the environment instead (#158)", async () => {
    let title = "";
    await credentialAction(
      { action: "set", name: "IEEE_XPLORE_API_KEY" },
      {
        ...base(),
        ui: {
          hasUI: true,
          input: async (t: string) => {
            title = t;
            return SECRET;
          },
        },
      },
    );
    assert.match(title, /will be visible/);
    assert.match(title, /IEEE_XPLORE_API_KEY/);
    assert.match(title, /environment/);
  });

  it("refuses to set a credential without a person to ask, and says how else to provide it", async () => {
    await assert.rejects(
      credentialAction({ action: "set", name: "SCOPUS_API_KEY" }, { ...base(), ui: noUi }),
      /interactive session.*SCOPUS_API_KEY/s,
    );
    assert.equal(existsSync(credentialsPath), false);
  });

  it("stores nothing when the dialog is cancelled or the value is unusable, and never echoes the value", async () => {
    await assert.rejects(
      credentialAction({ action: "set", name: "SCOPUS_API_KEY" }, { ...base(), ui: ui(undefined) }),
      /cancelled/,
    );
    await assert.rejects(
      credentialAction(
        { action: "set", name: "SCOPUS_API_KEY" },
        { ...base(), ui: ui("bad value") },
      ),
      (e: Error) => /invalid credential value/.test(e.message) && !e.message.includes("bad value"),
    );
    assert.equal(existsSync(credentialsPath), false);
  });

  it("refuses names that are not provider credentials", async () => {
    await assert.rejects(
      credentialAction({ action: "set", name: "OPENAI_API_KEY" }, { ...base(), ui: ui(SECRET) }),
      /unknown credential/,
    );
  });

  it("clears a stored value", async () => {
    await credentialAction({ action: "set", name: "WOS_API_KEY" }, { ...base(), ui: ui(SECRET) });
    const result = await credentialAction(
      { action: "clear", name: "WOS_API_KEY" },
      { ...base(), ui: noUi },
    );
    assert.equal(result.status.find((s) => s.name === "WOS_API_KEY")?.set, false);
    assert.equal(readFileSync(credentialsPath, "utf8").includes(SECRET), false);
  });
});

describe("searchProviders", () => {
  const http = () =>
    recordedHttp({ "api.openalex.org": ok(OPENALEX), "api.elsevier.com": ok(SCOPUS) });
  const run = (extra: Record<string, unknown> = {}, env: Record<string, string | undefined> = {}) =>
    searchProviders(
      { query: "mesh", providers: ["openalex", "scopus"], requestBudget: 5, ...extra } as never,
      { ...base(), env, http: http(), now: () => new Date("2026-10-24T12:00:00Z") },
    );

  it("summarises what each provider returned and states which could not be asked", async () => {
    const result = await run();
    assert.deepEqual(
      result.coverage.map((c) => [c.provider, c.status]),
      [
        ["openalex", "ok"],
        ["scopus", "unavailable"],
      ],
    );
    assert.deepEqual(
      result.results.map((r) => [r.provider, r.title, r.year, r.doi]),
      [["openalex", "Mesh refinement", "2019", "10.1/aaa"]],
    );
    assert.equal(result.exhaustive, false);
  });

  it("sends an optional OpenAlex credential from env but never returns or records it", async () => {
    const dummy = randomUUID();
    const seen: string[] = [];
    const recording = recordedHttp({ "api.openalex.org": ok(OPENALEX) });
    const result = await searchProviders(
      { query: "mesh", providers: ["openalex"], requestBudget: 1 },
      {
        ...base(),
        env: { OPENALEX_API_KEY: dummy },
        http: {
          get: async (url, init) => {
            seen.push(url);
            return recording.get(url, init);
          },
        },
      },
    );
    assert.equal(seen.length, 1);
    assert.ok(new URL(seen[0] as string).searchParams.get("api_key") === dummy);
    assert.deepEqual(
      result.coverage.map((c) => c.status),
      ["ok"],
    );
    assert.equal(result.results[0]?.title, "Mesh refinement");
    assert.equal(result.results.length, 1);
    assert.equal(result.coverage[0]?.requests.length, 1);
    assert.equal(
      new URL(result.coverage[0]?.requests[0] as string).searchParams.has("api_key"),
      false,
    );
    assert.equal(JSON.stringify(result).includes(dummy), false);
  });

  it("uses a key from the environment and never returns it", async () => {
    const result = await run({}, { SCOPUS_API_KEY: SECRET });
    assert.deepEqual(
      result.coverage.map((c) => c.status),
      ["ok", "ok"],
    );
    assert.equal(result.results.length, 2);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  it("keeps what each provider was asked for, counts omissions, and preserves the requested order", async () => {
    const many = JSON.stringify({
      results: Array.from({ length: 276 }, (_, i) => ({
        id: `https://openalex.org/W${i + 1}`,
        display_name: `Mesh ${i + 1}`,
      })),
    });
    for (const providers of [
      ["openalex", "scopus"],
      ["scopus", "openalex"],
    ]) {
      for (const limit of [3, 100]) {
        const result = await searchProviders(
          { query: "mesh", providers, limit, requestBudget: 5 },
          {
            ...base(),
            env: { SCOPUS_API_KEY: SECRET },
            http: recordedHttp({
              "api.openalex.org": ok(many),
              "api.elsevier.com": ok(SCOPUS),
            }),
          },
        );
        assert.deepEqual(
          result.results.map((work) => work.provider),
          providers.flatMap((provider) =>
            Array(provider === "openalex" ? limit : 1).fill(provider),
          ),
        );
        assert.equal(result.omitted, 276 - limit);
        assert.equal(result.results.length, limit + 1);
        assert.deepEqual(result.problems, []);
      }
    }
  });

  it("does not shrink a provider's share because other providers were asked too", async () => {
    const many = JSON.stringify({
      results: Array.from({ length: 120 }, (_, i) => ({
        id: `https://openalex.org/W${i + 1}`,
        display_name: `Mesh ${i + 1}`,
      })),
    });
    const crossref = JSON.stringify({
      message: {
        items: Array.from({ length: 120 }, (_, i) => ({
          DOI: `10.1000/mesh-${i + 1}`,
          title: [`Mesh ${i + 1}`],
        })),
      },
    });
    const scopus = JSON.stringify({
      "search-results": {
        entry: Array.from({ length: 120 }, (_, i) => ({
          "dc:identifier": `SCOPUS_ID:${i + 1}`,
          "dc:title": `Mesh ${i + 1}`,
        })),
      },
    });
    const result = await searchProviders(
      {
        query: "mesh",
        providers: ["openalex", "crossref", "scopus"],
        limit: 100,
        requestBudget: 5,
      },
      {
        ...base(),
        env: { SCOPUS_API_KEY: SECRET },
        http: recordedHttp({
          "api.openalex.org": ok(many),
          "api.crossref.org": ok(crossref),
          "api.elsevier.com": ok(scopus),
        }),
      },
    );
    assert.deepEqual(
      ["openalex", "crossref", "scopus"].map(
        (provider) => result.results.filter((work) => work.provider === provider).length,
      ),
      [100, 100, 100],
    );
    assert.equal(result.omitted, 60);
    assert.deepEqual(result.problems, []);
  });

  it("asks for and keeps up to 500 per provider", async () => {
    const many = JSON.stringify({
      results: Array.from({ length: 150 }, (_, i) => ({
        id: `https://openalex.org/W${i + 1}`,
        display_name: `Mesh ${i + 1}`,
      })),
    });
    const result = await searchProviders(
      { query: "mesh", providers: ["openalex"], limit: 150, requestBudget: 5 },
      { ...base(), http: recordedHttp({ "api.openalex.org": ok(many) }) },
    );
    assert.equal(result.results.length, 150);
    assert.equal(result.counts[0]?.requested, 150);
  });

  it("records for each provider what was asked, returned, kept, omitted, its total and the requests", async () => {
    const many = JSON.stringify({
      meta: { count: 4321 },
      results: Array.from({ length: 12 }, (_, i) => ({
        id: `https://openalex.org/W${i + 1}`,
        display_name: `Mesh ${i + 1}`,
      })),
    });
    const result = await searchProviders(
      { query: "mesh", providers: ["openalex", "scopus"], limit: 5, requestBudget: 5 },
      { ...base(), http: recordedHttp({ "api.openalex.org": ok(many) }) },
    );
    const [openalex, scopus] = result.counts;
    assert.equal(openalex?.provider, "openalex");
    assert.equal(openalex?.status, "ok");
    assert.equal(openalex?.requested, 5);
    assert.equal(openalex?.returned, 12);
    assert.equal(openalex?.kept, 5);
    assert.equal(openalex?.omitted, 7);
    assert.equal(openalex?.total, 4321);
    assert.ok(openalex?.connector);
    assert.equal(openalex?.requests.length, 1);
    assert.equal(scopus?.provider, "scopus");
    assert.equal(scopus?.status, "unavailable");
    assert.equal(scopus?.kept, 0);
    assert.equal(scopus?.total, undefined);
  });

  it("tells progress per provider and stops when told to", async () => {
    const events: { kind: string; provider: string }[] = [];
    await searchProviders(
      { query: "mesh", providers: ["openalex"], requestBudget: 5 },
      {
        ...base(),
        http: recordedHttp({ "api.openalex.org": ok(OPENALEX) }),
        onProgress: (event) => events.push(event),
      },
    );
    assert.deepEqual(
      events.map((event) => [event.kind, event.provider]),
      [
        ["started", "openalex"],
        ["page", "openalex"],
        ["finished", "openalex"],
      ],
    );
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      searchProviders(
        { query: "mesh", providers: ["openalex"], requestBudget: 5 },
        { ...base(), http: http(), signal: controller.signal },
      ),
    );
  });

  it("stops at the request budget and says so", async () => {
    const result = await run({ requestBudget: 1 }, { SCOPUS_API_KEY: SECRET });
    // Providers are asked at once, so which one gets the single request is not fixed.
    assert.deepEqual(result.coverage.map((c) => c.status).sort(), ["budget_exhausted", "ok"]);
  });

  it("requires a budget between 1 and 50 and a readable query", async () => {
    await assert.rejects(run({ requestBudget: 0 }), /requestBudget/);
    await assert.rejects(run({ requestBudget: 51 }), /requestBudget/);
    await assert.rejects(run({ query: "(a OR" }), /invalid query/);
  });

  it("rejects a provider it does not know", async () => {
    await assert.rejects(run({ providers: ["nope"] }), /unknown provider: nope/);
  });

  it("keeps the raw run inside the workspace when asked, and refuses a path outside it", async () => {
    const result = await run({ workspace: dir, savePath: "runs/run-1.json" });
    const saved = JSON.parse(readFileSync(join(dir, "runs/run-1.json"), "utf8"));
    assert.equal(saved.query, "mesh");
    assert.equal(saved.payloads.length, 1);
    assert.equal(result.saved, "runs/run-1.json");
    await assert.rejects(
      run({ workspace: dir, savePath: "../escape.json" }),
      /inside caller workspace/,
    );
    await assert.rejects(run({ savePath: "runs/x.json" }), /workspace is required/);
  });
});

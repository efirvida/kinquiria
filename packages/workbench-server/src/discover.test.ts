import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { DISCOVERY_PROVIDERS } from "@gentle-science/harness";
import { refusingHttp } from "./discover.js";
import { createFixtureProject, type FixtureProject } from "./fixture.js";
import {
  type MethodName,
  type Methods,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { createWorkbenchServer, type WorkbenchServerOptions } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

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
    const parsed = await call("discover.parse", { text: "mesh OR wave" });
    assert.ok(parsed.ok);
    // Crossref takes an AND of plain terms only.
    assert.equal(parsed.formatted.crossref, undefined);
    assert.match(parsed.unsupported?.crossref ?? "", /\S/);
    assert.equal(parsed.formatted.openalex, "(mesh OR wave)");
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

async function project(context: Context, ...names: string[]) {
  for (const name of names) await copyFile(REFS, join(context.fixture.projectDir, name));
}

test("library.importFile admits a .bib through normalize, resolve and admit and reports each outcome", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const before = (await context.call("library.sources", { libraryId: "thesis" })).total;
    const report = await context.call("library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    assert.equal(report.format, "bibtex");
    assert.equal(report.entries, 4);
    assert.equal(report.admitted.length, 2);
    assert.equal(report.matched.length, 1);
    assert.equal(report.conflicts.length, 1);
    assert.equal(report.conflicts[0]?.reason, "no-identifier-match");
    assert.equal(report.degraded.length, 1, "one admitted entry has no abstract");
    for (const id of [...report.admitted, ...report.matched, ...report.degraded])
      assert.match(id, /^S-\d{4}$/);
    const after = await context.call("library.sources", { libraryId: "thesis" });
    assert.equal(after.total, before + 2);
    const titles = after.rows.map((row) => row.title);
    assert.ok(titles.includes("Wave propagation on adaptive grids"));
    const changed = context.events.filter((e) => e.event === "library.changed");
    assert.deepEqual(
      changed.map((e) => e.data),
      [{ libraryId: "thesis" }],
    );
  }));

test("library.importFile run again matches the existing entries and adds nothing", () =>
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
    assert.deepEqual([...again.matched].sort(), [...first.admitted, ...first.matched].sort());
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

test("library.importFile refuses a path outside the project, a symlink, an unknown format and a missing file", () =>
  withDiscover(async (context) => {
    await project(context, "refs.bib");
    const outside = join(context.dir, "outside.bib");
    await copyFile(REFS, outside);
    await symlink(outside, join(context.fixture.projectDir, "link.bib"));
    await writeFile(join(context.fixture.projectDir, "notes.txt"), "x");
    const code = async (params: { path: string; format?: "bibtex" | "ris" | "csl-json" }) =>
      errorOf(await context.raw("library.importFile", { libraryId: "thesis", ...params })).code;
    assert.equal(await code({ path: outside }), "rejected");
    assert.equal(await code({ path: "../outside.bib" }), "rejected");
    assert.equal(await code({ path: "link.bib" }), "rejected");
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
    assert.equal(ris.admitted.length, 1);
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
    assert.equal(csl.admitted.length, 1);
  }));

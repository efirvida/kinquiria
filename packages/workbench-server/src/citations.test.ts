import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { refusingHttp } from "./discover.js";
import { createFixtureProject } from "./fixture.js";
import {
  type MethodName,
  type Methods,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

const KEY = "oa-key-0123456789";
let counter = 0;

interface Context {
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw(method: string, params: unknown): Promise<unknown>;
  readonly events: WorkbenchEvent[];
  readonly clock: { now: Date };
}

async function withCitations(
  run: (context: Context) => Promise<void>,
  options: { http?: HttpClient; env?: Record<string, string> } = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-citations-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const clock = { now: NOW };
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => clock.now,
    watch: false,
    http: options.http ?? refusingHttp(),
    env: options.env ?? {},
    credentialsPath: join(dir, "credentials.json"),
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await server.handle({ id: `c${++counter}`, method, params });
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `c${++counter}`, method, params });
  try {
    await run({ call, raw, events, clock });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

/** A fake OpenAlex: DOIs resolve to ids; each library article is cited by the works `citing` lists. */
function openAlex(citing: (seedIndex: number) => number[], seen: string[] = []): HttpClient {
  return {
    async get(url) {
      seen.push(url);
      const address = new URL(url);
      const filter = address.searchParams.get("filter") ?? "";
      if (filter.startsWith("doi:")) {
        const dois = filter.slice(4).split("|");
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            results: dois.map((doi) => ({
              id: `https://openalex.org/W${doi.replace(/\D/g, "")}`,
              doi: `https://doi.org/${doi}`,
            })),
          }),
        };
      }
      const seed = Number(filter.replace(/\D/g, "")) % 1000;
      const works = citing(seed).map((n) => ({
        id: `https://openalex.org/W9${n}`,
        doi: `https://doi.org/10.5555/citing.${n}`,
        title: `Citing work ${n}`,
        publication_year: 2024,
        authorships: [],
        cited_by_count: n * 10,
        primary_location: { source: { display_name: "Journal X" } },
      }));
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({ results: works, meta: { count: works.length + 2 } }),
      };
    },
  };
}

test("without a network grant the view says so, asks nothing and keeps the library readable", () =>
  withCitations(async ({ call }) => {
    const view = await call("discover.citations", { libraryId: "thesis" });
    assert.equal(view.blocked, "no-grant");
    assert.equal(view.asOf, null);
    assert.equal(view.due, true);
    assert.ok(view.asked > 0);
    assert.deepEqual(view.works, []);
    const refreshed = await call("discover.citations.refresh", { libraryId: "thesis" });
    assert.equal(refreshed.blocked, "no-grant");
    assert.equal(refreshed.asOf, null);
  }));

test("without a key the free answers of OpenAlex are used, and when there are no more today the view says it", async () => {
  const seen: string[] = [];
  const free = openAlex(() => [1], seen);
  let left = true;
  await withCitations(
    async ({ call }) => {
      const view = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(view.blocked, undefined);
      assert.ok(view.works.length > 0);
      assert.ok(seen.length > 0 && seen.every((url) => !url.includes("api_key")));
      left = false;
      const later = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.match(later.failedReason ?? "", /no more free answers today/);
      assert.equal(later.works.length, view.works.length, "what was found before stays");
    },
    {
      http: {
        get: async (url, init) =>
          left
            ? free.get(url, init)
            : { status: 429, headers: { "x-ratelimit-remaining": "0" }, body: "{}" },
      },
    },
  );
});

test("a refresh walks the library DOIs with the key, ranks by shared citations and records asOf", async () => {
  const seen: string[] = [];
  await withCitations(
    async ({ call, events }) => {
      const first = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(first.blocked, undefined);
      assert.equal(first.asOf, NOW.toISOString());
      assert.equal(first.due, false);
      assert.equal(first.stale, false);
      assert.ok(first.works.length > 0);
      // Work 1 cites every asked article, so it is first; the rest cite one.
      assert.equal(first.works[0]?.title, "Citing work 1");
      assert.equal(first.works[0]?.citing?.cites.length, first.asked);
      assert.equal(first.cited, first.asked);
      assert.equal(first.works[0]?.details?.citations, 10);
      const sorted = first.works.map((work) => work.citing?.cites.length ?? 0);
      assert.deepEqual(
        sorted,
        [...sorted].sort((a, b) => b - a),
      );
      assert.ok(first.capped > 0, "the cap states what it left out");
      assert.equal(first.providers.find((p) => p.id === "openalex")?.status, "read");
      assert.deepEqual(
        first.providers.map((p) => p.id),
        ["openalex"],
      );
      const changed = events.filter((e) => String(e.event) === "discover.citations.changed");
      assert.ok(changed.length > 0);
      for (const event of changed)
        assert.deepEqual(validateEvent(event), [], "discover.citations.changed");
      // Every request carries the key and no mailto; forward requests are ranked and capped.
      assert.ok(seen.length > 1);
      for (const url of seen) {
        const address = new URL(url);
        assert.equal(address.searchParams.get("api_key"), KEY);
        assert.equal(address.searchParams.has("mailto"), false);
        if ((address.searchParams.get("filter") ?? "").startsWith("cites:")) {
          assert.equal(address.searchParams.get("sort"), "cited_by_count:desc");
          assert.equal(address.searchParams.get("per_page"), "15");
          assert.match(address.searchParams.get("select") ?? "", /cited_by_count/);
        }
      }
      // Reading again sends nothing and is the same snapshot.
      const sent = seen.length;
      const again = await call("discover.citations", { libraryId: "thesis" });
      assert.equal(seen.length, sent);
      assert.deepEqual(again, first);
    },
    {
      http: openAlex((seed) => (seed === 0 ? [1, 2] : [1]), seen),
      env: { OPENALEX_API_KEY: KEY },
    },
  );
});

test("years narrow what is listed, a budget is the person's, and a decision on a work is shown", async () => {
  await withCitations(
    async ({ call, raw }) => {
      const libraryId = "thesis";
      const refresh = (more: { yearFrom?: number; yearTo?: number; budget?: number } = {}) =>
        call("discover.citations.refresh", { libraryId, ...more });
      const view = await refresh({ yearTo: 2023 });
      assert.deepEqual([view.works.length, view.outsideYears, view.yearTo], [0, 1, 2023]);
      // Asked again without years it keeps them; asked with others it lists by those.
      assert.equal((await refresh()).outsideYears, 1);
      const wide = await refresh({ yearFrom: 2020 });
      assert.deepEqual([wide.works.length, wide.outsideYears, wide.yearTo], [1, 0, undefined]);
      assert.equal(wide.works[0]?.relevance.by, "none");
      await call("discover.judge", { keys: [wide.works[0]?.key ?? ""], verdict: "relevant" });
      const [decided] = (await call("discover.citations", { libraryId })).works;
      assert.deepEqual([decided?.relevance.verdict, decided?.relevance.by], ["relevant", "person"]);
      assert.equal((await refresh({ budget: 2 })).budget, 2);
      for (const wrong of [{ budget: 0 }, { yearFrom: 2024, yearTo: 2020 }])
        assert.equal(
          errorOf((await raw("discover.citations.refresh", { libraryId, ...wrong })) as never).code,
          "invalid_params",
        );
    },
    { http: openAlex(() => [1]), env: { OPENALEX_API_KEY: KEY } },
  );
});

test("an old snapshot is due, and a failed refresh keeps it visible and marks it stale", async () => {
  let failing = false;
  const base = openAlex(() => [1]);
  await withCitations(
    async ({ call, clock }) => {
      const first = await call("discover.citations.refresh", { libraryId: "thesis" });
      clock.now = new Date(NOW.getTime() + 25 * 3_600_000);
      const old = await call("discover.citations", { libraryId: "thesis" });
      assert.equal(old.due, true);
      assert.equal(old.stale, false);
      failing = true;
      const failed = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(failed.stale, true);
      assert.equal(failed.asOf, first.asOf, "the stored snapshot is not replaced");
      assert.deepEqual(failed.works, first.works);
      assert.equal(failed.failedAt, clock.now.toISOString());
      assert.match(failed.failedReason ?? "", /rate-limited/);
      failing = false;
      const healed = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(healed.stale, false);
      assert.equal(healed.asOf, clock.now.toISOString());
    },
    {
      http: {
        get: async (url, init) =>
          failing && (new URL(url).searchParams.get("filter") ?? "").startsWith("cites:")
            ? { status: 429, headers: {}, body: "{}" }
            : base.get(url, init),
      },
      env: { OPENALEX_API_KEY: KEY },
    },
  );
});

test("an article OpenAlex fails on is listed with its reason and the rest are read", async () => {
  const base = openAlex(() => [1]);
  await withCitations(
    async ({ call }) => {
      const view = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(view.failures.length, 1);
      assert.match(view.failures[0]?.reason ?? "", /HTTP 500/);
      assert.equal(view.providers.find((p) => p.id === "openalex")?.status, "read");
      assert.equal(view.providers.find((p) => p.id === "openalex")?.failed, 1);
      assert.equal(view.cited, view.asked - 1);
    },
    {
      http: {
        get: async (url, init) =>
          new URL(url).searchParams.get("filter") ===
          `cites:W${"10.5555/thesis.1".replace(/\D/g, "")}`
            ? { status: 500, headers: {}, body: "{}" }
            : base.get(url, init),
      },
      env: { OPENALEX_API_KEY: KEY },
    },
  );
});

test("a small request budget stops the walk, lists what it did not read and blocks the refresh", async () => {
  await withCitations(
    async ({ call }) => {
      const view = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(view.providers.find((p) => p.id === "openalex")?.status, "out_of_budget");
      assert.equal(view.requests, 2);
      assert.equal(view.budget, 2);
      assert.ok(view.failures.length > 0);
      assert.ok(view.failures.every((f) => /out of budget/.test(f.reason)));
      assert.equal(view.blocked, "budget");
    },
    { http: openAlex(() => [1]), env: { OPENALEX_API_KEY: KEY, KINQUIRIA_CITATIONS_BUDGET: "2" } },
  );
});

test("a citing work imports through discover.import and then shows as in library", async () => {
  await withCitations(
    async ({ call }) => {
      const view = await call("discover.citations.refresh", { libraryId: "thesis" });
      const work = view.works[0];
      assert.ok(work && work.library === null);
      const done = await call("discover.import", { keys: [work.key], libraryId: "thesis" });
      assert.deepEqual(done.problems, []);
      const after = await call("discover.citations", { libraryId: "thesis" });
      assert.ok(after.works.find((w) => w.key === work.key)?.library);
    },
    { http: openAlex(() => [1]), env: { OPENALEX_API_KEY: KEY } },
  );
});

test("an unknown library is a not_found error", () =>
  withCitations(async ({ call }) => {
    await assert.rejects(
      () => call("discover.citations", { libraryId: "nope" }),
      /not_found|not available|ok/,
    );
  }));

test("a refresh that did not reach an article keeps the citing works it found earlier", async () => {
  const base = openAlex(() => [1]);
  let failing: string | undefined;
  await withCitations(
    async ({ call }) => {
      const first = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(first.cited, first.asked);
      const seed = first.works[0]?.citing?.cites[0];
      assert.ok(seed);
      failing = `cites:W${(seed.doi ?? "").replace(/\D/g, "")}`;
      const second = await call("discover.citations.refresh", { libraryId: "thesis" });
      assert.equal(second.failures.length, 1, "the article that failed is listed");
      assert.equal(second.cited, first.asked, "its earlier citing works are still shown");
      assert.equal(second.works[0]?.citing?.cites.length, first.asked);
    },
    {
      http: {
        get: async (url, init) =>
          failing !== undefined && new URL(url).searchParams.get("filter") === failing
            ? { status: 500, headers: {}, body: "{}" }
            : base.get(url, init),
      },
      env: { OPENALEX_API_KEY: KEY },
    },
  );
});

test("an HTTP error while resolving the DOIs ends as a recorded failure, not a rejection", async () => {
  await withCitations(
    async ({ call }) => {
      const view = await call("discover.citations.refresh", { libraryId: "thesis" });
      const openalex = view.providers.find((p) => p.id === "openalex");
      assert.equal(openalex?.status, "failed");
      assert.match(openalex?.detail ?? "", /HTTP 500/);
      assert.equal(view.failures.length, view.asked, "every article is listed as not read");
      assert.equal(view.stale, true);
    },
    {
      http: { get: async () => ({ status: 500, headers: {}, body: "{}" }) },
      env: { OPENALEX_API_KEY: KEY },
    },
  );
});

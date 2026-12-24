import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { admitImport, createLibrary, ingestBibtex, loadLibraryState } from "@kinquiria/library";
import { expandFromSeeds } from "./discover-expand.js";

const KEY = "oa-key-0123456789abcdef";

/** A workspace with a library of `seeds` sources, each with a DOI. */
async function withSeeds(seeds: number, run: (workspace: string) => Promise<void>) {
  const workspace = mkdtempSync(join(tmpdir(), "discover-expand-"));
  try {
    const root = join(workspace, "papers");
    createLibrary({ root, id: "papers", name: "Papers", ts: "2026-10-26T00:00:00Z" });
    mkdirSync(join(workspace, ".kinquiria", "discover"), { recursive: true });
    const bib = Array.from(
      { length: seeds },
      (_, i) =>
        `@article{s${i},\n title={Seed ${i}},\n author={Ada Lovelace},\n year={2020},\n doi={10.5555/seed.${i}}\n}`,
    ).join("\n");
    const ingested = ingestBibtex(bib);
    await admitImport({
      root,
      importId: "I-0001",
      inputName: "seeds.bib",
      entries: ingested.entries,
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      provider: "bibtex",
      state: loadLibraryState(root),
      actor: { id: "test" },
      ts: "2026-10-26T00:00:00Z",
    });
    await run(workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

const node = (id: number, refs: number[] = []) => ({
  id: `https://openalex.org/W${id}`,
  title: `Paper ${id}`,
  publication_year: 2024,
  authorships: [],
  referenced_works: refs.map((ref) => `https://openalex.org/W${ref}`),
});
const body = (results: unknown[]) => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ results }),
});
const base = (workspace: string, http: HttpClient) => ({
  workspace,
  libraryRoot: "papers",
  direction: "references" as const,
  depth: 1,
  budget: 50,
  http,
  now: () => new Date("2026-12-08T00:00:00Z"),
  sleep: async () => {},
});

test("the OpenAlex key is sent with every request when one is given, and only then", async () => {
  await withSeeds(2, async (workspace) => {
    for (const given of [true, false]) {
      const urls: string[] = [];
      await expandFromSeeds({
        ...base(workspace, {
          get: async (url) => {
            urls.push(url);
            return body([]);
          },
        }),
        ...(given ? { openAlexKey: KEY } : {}),
      });
      assert.ok(urls.length > 0);
      assert.deepEqual(
        urls.map((url) => new URL(url).searchParams.get("api_key")),
        urls.map(() => (given ? KEY : null)),
      );
    }
  });
});

test("a 429 and a 5xx are retried with backoff, then the walk goes on", async () => {
  await withSeeds(1, async (workspace) => {
    const answers = [429, 503, 200];
    const waits: number[] = [];
    const record = await expandFromSeeds({
      ...base(workspace, {
        get: async () => {
          const status = answers.shift() ?? 200;
          return status === 200
            ? body([node(1)])
            : { status, headers: status === 429 ? { "retry-after": "2" } : {}, body: "" };
        },
      }),
      sleep: async (ms: number) => {
        waits.push(ms);
      },
    });
    assert.equal(record.stoppedBy, "done");
    assert.equal(record.used, 3);
    assert.equal(waits.length, 2);
    assert.equal(waits[0], 2000);
    assert.ok((waits[1] as number) > 0);
  });
});

test("a request that keeps failing ends the walk as an error naming the status", async () => {
  await withSeeds(1, async (workspace) => {
    const record = await expandFromSeeds({
      ...base(workspace, { get: async () => ({ status: 500, headers: {}, body: "" }) }),
    });
    assert.equal(record.stoppedBy, "error");
    assert.match(record.detail ?? "", /500/);
  });
});

test("seeds beyond the 200 cap are counted, not dropped silently", async () => {
  await withSeeds(205, async (workspace) => {
    const record = await expandFromSeeds(base(workspace, { get: async () => body([]) }));
    assert.equal(record.seeds, 200);
    assert.equal(record.seedsDropped, 5);
  });
});

test("frontier works beyond the 50 cap are counted", async () => {
  await withSeeds(1, async (workspace) => {
    const refs = Array.from({ length: 60 }, (_, i) => 100 + i);
    const record = await expandFromSeeds(
      base(workspace, {
        get: async (url) => {
          const filter = new URL(url).searchParams.get("filter") ?? "";
          if (new URL(url).searchParams.has("page")) return body([]);
          if (filter.startsWith("doi:")) return body([node(1, refs)]);
          const ids = filter
            .slice("openalex:".length)
            .split("|")
            .map((id) => Number(id.slice(1)));
          return body(ids.map((id) => node(id)));
        },
      }),
    );
    assert.equal(record.candidates.length, 60);
    assert.equal(record.frontierDropped, 10);
  });
});

test("a walk that drops nothing leaves both counts absent", async () => {
  await withSeeds(1, async (workspace) => {
    const record = await expandFromSeeds(base(workspace, { get: async () => body([]) }));
    assert.equal(record.seedsDropped, undefined);
    assert.equal(record.frontierDropped, undefined);
  });
});

test("the DOI checks of an expansion are reported under a budget", async () => {
  await withSeeds(1, async (workspace) => {
    const record = await expandFromSeeds(
      base(workspace, {
        get: async (url) => {
          if (new URL(url).hostname === "doi.org")
            return { status: 200, headers: {}, body: '{"responseCode":1}' };
          const filter = new URL(url).searchParams.get("filter") ?? "";
          return filter.startsWith("doi:")
            ? body([node(1, [7])])
            : body([{ ...node(7), doi: "https://doi.org/10.5555/cand.7" }]);
        },
      }),
    );
    assert.deepEqual(record.doiChecks, {
      requested: 1,
      cached: 0,
      checked: 1,
      skipped: 0,
      unverified: 0,
    });
  });
});

test("a cancelled walk stops, records what it had and says it was cancelled", async () => {
  await withSeeds(1, async (workspace) => {
    const controller = new AbortController();
    const record = await expandFromSeeds({
      ...base(workspace, {
        get: async () => {
          controller.abort();
          return body([node(1, [7])]);
        },
      }),
      signal: controller.signal,
    });
    assert.equal(record.stoppedBy, "error");
    assert.equal(record.detail, "cancelled");
  });
});

test("progress is told for every page fetched", async () => {
  await withSeeds(1, async (workspace) => {
    const events: unknown[] = [];
    await expandFromSeeds({
      ...base(workspace, { get: async () => body([]) }),
      onProgress: (event: unknown) => events.push(event),
    });
    assert.ok(events.length >= 1);
    assert.deepEqual((events[0] as { kind: string }).kind, "page");
  });
});

test("a work the library cites keeps which of its references cite it, by DOI", async () => {
  await withSeeds(2, async (workspace) => {
    const seed = (i: number, refs: number[]) => ({
      ...node(i, refs),
      doi: `https://doi.org/10.5555/SEED.${i}`,
    });
    const record = await expandFromSeeds(
      base(workspace, {
        get: async (url) =>
          body(
            new URL(url).searchParams.get("filter")?.startsWith("doi:")
              ? [seed(0, [7, 8]), seed(1, [7])]
              : [node(7), node(8)],
          ),
      }),
    );
    assert.deepEqual(
      record.candidates.map(({ citedBy, citedByDois }) => [citedBy, citedByDois]),
      [
        [2, ["10.5555/seed.0", "10.5555/seed.1"]],
        [1, ["10.5555/seed.0"]],
      ],
    );
  });
});

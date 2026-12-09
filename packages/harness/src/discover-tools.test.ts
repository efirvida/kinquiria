import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { readRun, runDiscover } from "./index.js";

const rows = (n: number, doi = false) =>
  JSON.stringify({
    meta: { count: 9000 },
    results: Array.from({ length: n }, (_, i) => ({
      id: `https://openalex.org/W${i + 1}`,
      display_name: `Mesh ${i + 1}`,
      ...(doi ? { doi: `https://doi.org/10.1/m${i + 1}` } : {}),
    })),
  });
const run = async (
  http: HttpClient,
  extra: Record<string, unknown> = {},
  check?: (workspace: string, result: Awaited<ReturnType<typeof runDiscover>>) => void,
) => {
  const workspace = mkdtempSync(join(tmpdir(), "discover-run-"));
  try {
    const result = await runDiscover(
      {
        workspace,
        question: "mesh?",
        queries: [{ query: "mesh", providers: ["openalex"] }],
        requestBudget: 5,
        ...extra,
      } as never,
      { credentialsPath: join(workspace, "c.json"), env: {}, http },
    );
    check?.(workspace, result);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
};
const answer = (body: string): HttpClient => ({
  get: async (url) =>
    new URL(url).hostname === "doi.org"
      ? { status: 200, headers: {}, body: '{"responseCode":1}' }
      : { status: 200, headers: {}, body },
});

test("discover_run keeps its own limit: up to 500 per provider, none above", async () => {
  await run(answer(rows(150)), { limit: 150 }, (workspace, result) => {
    const stored = readRun(workspace, result.runId);
    assert.equal(stored?.keys.length, 150);
  });
  await assert.rejects(run(answer(rows(1)), { limit: 501 }), /limit/);
});

test("discover_run records what each provider was asked, returned, kept and left out", async () => {
  await run(answer(rows(12)), { limit: 5 }, (workspace, result) => {
    const coverage = readRun(workspace, result.runId)?.queries[0]?.coverage[0];
    assert.equal(coverage?.requested, 5);
    assert.equal(coverage?.returned, 12);
    assert.equal(coverage?.kept, 5);
    assert.equal(coverage?.omitted, 7);
    assert.equal(coverage?.total, 9000);
    assert.ok(coverage?.connector);
    assert.equal(coverage?.requests?.length, 1);
    assert.equal(result.queries[0]?.coverage[0]?.omitted, 7);
  });
});

test("discover_run reports its DOI checks", async () => {
  await run(answer(rows(3, true)), {}, (_workspace, result) => {
    assert.deepEqual(result.doiChecks, {
      requested: 3,
      cached: 0,
      checked: 3,
      skipped: 0,
      unverified: 0,
    });
  });
});

test("discover_run keeps its DOI checks in the run record", async () => {
  await run(answer(rows(3, true)), {}, (workspace, result) => {
    assert.deepEqual(readRun(workspace, result.runId)?.doiChecks, result.doiChecks);
    assert.equal(readRun(workspace, result.runId)?.doiChecks?.requested, 3);
  });
});

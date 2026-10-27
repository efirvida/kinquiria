import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import type { HttpClient } from "@gentle-science/discovery";
import { verifyDois } from "./discover-doi.js";

const response = (status: number, responseCode: unknown) => ({
  status,
  headers: {},
  body: JSON.stringify({ responseCode }),
});
function fixture(t: TestContext) {
  const workspace = mkdtempSync(join(tmpdir(), "doi-test-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}
test("DOI handle codes, normalization, malformed and offline answers are conservative", async (t) => {
  const workspace = fixture(t);
  const seen: string[] = [];
  const answers = [
    response(200, 1),
    response(404, 100),
    response(200, 200),
    response(500, 100),
    response(200, "1"),
    { status: 200, headers: {}, body: "bad" },
  ];
  const http: HttpClient = {
    get: async (url) => {
      seen.push(url);
      const answer = answers.shift();
      if (!answer) throw Error("offline");
      return answer;
    },
  };
  const out = await verifyDois(
    [" DOI:10.1/A ", "10.1/b", "10.1/c", "10.1/d", "10.1/e", "10.1/f", "10.1/g"],
    { workspace, http, concurrency: 1 },
  );
  assert.deepEqual(
    [...out.values()],
    ["valid", "not_found", "valid", "unverified", "unverified", "unverified", "unverified"],
  );
  assert.equal(seen[0], "https://doi.org/api/handles/10.1%2Fa");
  assert.equal(out.get("10.1/a"), "valid");
});
test("offline refusal leaves every DOI unverified without falling back to fetch", async (t) => {
  const workspace = fixture(t);
  const fetch = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = async () => {
    sent++;
    throw new Error("network forbidden");
  };
  try {
    const result = await verifyDois(["10.1/a", "10.1/b"], {
      workspace,
      http: {
        get: async () => {
          throw new Error("offline refusal");
        },
      },
    });
    assert.deepEqual([...result.values()], ["unverified", "unverified"]);
    assert.equal(sent, 0);
  } finally {
    globalThis.fetch = fetch;
  }
});

test("valid and negative cache have separate TTLs; unverified is not cached", async (t) => {
  const workspace = fixture(t);
  let calls = 0;
  let time = 0;
  const http: HttpClient = {
    get: async (url) => {
      calls++;
      return url.endsWith("a")
        ? response(200, 1)
        : url.endsWith("b")
          ? response(404, 100)
          : response(503, 0);
    },
  };
  const opts = { workspace, http, now: () => new Date(time) };
  await verifyDois(["10.1/a", "10.1/b", "10.1/c"], opts);
  await verifyDois(["https://doi.org/10.1/A", "10.1/b"], opts);
  assert.equal(calls, 3);
  time = 3 * 86400000;
  await verifyDois(["10.1/a", "10.1/b", "10.1/c"], opts);
  assert.equal(calls, 5);
  time = 90 * 86400000;
  await verifyDois(["10.1/a"], opts);
  assert.equal(calls, 6);
});
test("429 retries three times, honors shared bounded waits and gives up conservatively", async (t) => {
  const workspace = fixture(t);
  let calls = 0;
  const waits: number[] = [];
  const opts = {
    workspace,
    sleep: async (ms: number) => {
      waits.push(ms);
    },
    http: {
      get: async () =>
        ++calls === 2
          ? response(200, 1)
          : { status: 429, headers: { "retry-after": "120" }, body: "" },
    },
  };
  assert.equal((await verifyDois(["10.1/a"], opts)).get("10.1/a"), "valid");
  assert.deepEqual(waits, [60000]);
  calls = 10;
  assert.equal((await verifyDois(["10.1/b"], opts)).get("10.1/b"), "unverified");
  assert.equal(calls, 14);
});
test("concurrency and maxChecks bound unique requests; pre-aborted sends nothing", async (t) => {
  const workspace = fixture(t);
  let active = 0;
  let peak = 0;
  let calls = 0;
  const http: HttpClient = {
    get: async () => {
      calls++;
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return response(200, 1);
    },
  };
  const dois = Array.from({ length: 10 }, (_, i) => `10.1/${i}`);
  const out = await verifyDois(dois, { workspace, http, concurrency: 2, maxChecks: 5 });
  assert.equal(calls, 5);
  assert.equal(peak, 2);
  assert.equal([...out.values()].filter((x) => x === "unverified").length, 5);
  const signal = AbortSignal.abort();
  await verifyDois(["10.1/absent"], { workspace, http, signal });
  assert.equal(calls, 5);
});

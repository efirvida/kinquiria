import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hostLimited } from "./host-limit.js";
import type { HttpClient } from "./http.js";

/** A client whose requests finish only when the test says so, recording how many run per host. */
function gated() {
  const inFlight = new Map<string, number>();
  const peak = new Map<string, number>();
  const pending: (() => void)[] = [];
  const client: HttpClient = {
    get(url) {
      const host = new URL(url).host;
      inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
      peak.set(host, Math.max(peak.get(host) ?? 0, inFlight.get(host) ?? 0));
      return new Promise((resolve) => {
        pending.push(() => {
          inFlight.set(host, (inFlight.get(host) ?? 1) - 1);
          resolve({ status: 200, headers: {}, body: url });
        });
      });
    },
  };
  return { client, peak, pending };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("at most N requests in flight per host (ADR-0028)", () => {
  it("holds the third request to a host until one finishes, and lets other hosts through", async () => {
    const { client, peak, pending } = gated();
    const limited = hostLimited(client, 2);
    const all = [
      limited.get("https://doi.org/a"),
      limited.get("https://doi.org/b"),
      limited.get("https://doi.org/c"),
      limited.get("https://api.crossref.org/x"),
    ];
    await tick();
    assert.equal(
      pending.length,
      3,
      "two to doi.org and one to Crossref start; the third doi.org waits",
    );
    pending.shift()?.();
    await tick();
    assert.equal(pending.length, 3, "the freed slot goes to the waiting request");
    while (pending.length > 0) {
      pending.shift()?.();
      await tick();
    }
    const bodies = (await Promise.all(all)).map((r) => r.body);
    assert.deepEqual(bodies, [
      "https://doi.org/a",
      "https://doi.org/b",
      "https://doi.org/c",
      "https://api.crossref.org/x",
    ]);
    assert.equal(peak.get("doi.org"), 2);
    assert.equal(peak.get("api.crossref.org"), 1);
  });

  it("a failed request frees its slot", async () => {
    let calls = 0;
    const failing: HttpClient = {
      async get() {
        calls++;
        throw new Error("boom");
      },
    };
    const limited = hostLimited(failing, 1);
    await assert.rejects(limited.get("https://h.example/1"), /boom/);
    await assert.rejects(limited.get("https://h.example/2"), /boom/);
    assert.equal(calls, 2);
  });
});

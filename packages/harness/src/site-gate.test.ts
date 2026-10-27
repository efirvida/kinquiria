import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type HttpClient, type HttpResponse, SiteBlockedError } from "@gentle-science/discovery";
import { type BrowserSession, pausableLimit, SiteGate } from "./site-gate.js";

const ok = (body: string): HttpResponse => ({ status: 200, headers: {}, body });
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A browser whose windows the test opens and closes, recording how many are open at once. */
function fakeBrowser() {
  const windows: { url: string; settle(result: "passed" | "skipped"): void; aborted: boolean }[] =
    [];
  let open = 0;
  let mostOpen = 0;
  const fetched: string[] = [];
  // Like a real browser: a site shows its check until the person passed it in a window.
  const passed = new Set<string>();
  const http: HttpClient = {
    async get(url) {
      fetched.push(url);
      const host = new URL(url).host;
      return passed.has(host)
        ? ok(`browser:${url}`)
        : { status: 403, headers: {}, body: "<title>Just a moment...</title>" };
    },
  };
  const browser: BrowserSession = {
    http,
    challenge(url, signal) {
      open++;
      mostOpen = Math.max(mostOpen, open);
      return new Promise((resolve) => {
        const entry = {
          url,
          aborted: false,
          settle(result: "passed" | "skipped") {
            open--;
            if (result === "passed") passed.add(new URL(url).host);
            resolve(result);
          },
        };
        signal.addEventListener("abort", () => {
          entry.aborted = true;
          entry.settle("skipped");
        });
        windows.push(entry);
      });
    },
  };
  return { browser, windows, fetched, passed, mostOpen: () => mostOpen };
}

const plain: HttpClient = { get: async (url) => ok(`plain:${url}`) };

describe("a robot check is the person's to pass (ADR-0028 decision 4)", () => {
  it("every work on the site waits for one window; once passed, the site is reached through the browser", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser);
    const first = gate.blocked("https://journal.example/a");
    const second = gate.blocked("https://journal.example/b");
    // A work that met no check, asking the same site, waits too.
    const third = gate.client(plain).get("https://journal.example/c");
    await tick();
    assert.equal(fake.windows.length, 1, "one window for the site");
    assert.equal(gate.state().showing?.host, "journal.example");
    assert.equal(gate.state().showing?.waiting, 3);
    fake.windows[0]?.settle("passed");
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal((await third).body, "browser:https://journal.example/c");
    assert.equal(
      (await gate.client(plain).get("https://other.example/x")).body,
      "plain:https://other.example/x",
    );
  });

  it("sites queue: one window at a time for the whole pass, each site once", async () => {
    const fake = fakeBrowser();
    const states: number[] = [];
    const gate = new SiteGate(fake.browser, (state) => states.push(state.queued));
    const a = gate.blocked("https://a.example/1");
    const b = gate.blocked("https://b.example/1");
    const b2 = gate.blocked("https://b.example/2");
    await tick();
    assert.equal(fake.windows.length, 1);
    assert.equal(gate.state().queued, 1);
    fake.windows[0]?.settle("passed");
    await a;
    await tick();
    assert.equal(fake.windows.length, 2, "the next site's window opens after the first closed");
    assert.equal(fake.windows[1]?.url, "https://b.example/1");
    fake.windows[1]?.settle("passed");
    assert.deepEqual(await Promise.all([b, b2]), [true, true]);
    assert.equal(fake.mostOpen(), 1);
    assert.equal(fake.windows.length, 2, "b.example was shown once for its two works");
  });

  it("skipping a site closes its window and ends its works as blocked", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser);
    const waiting = gate.blocked("https://wiley.example/a");
    await tick();
    gate.skip("wiley.example");
    assert.equal(await waiting, false);
    assert.equal(fake.windows[0]?.aborted, true);
    await assert.rejects(gate.client(plain).get("https://wiley.example/pdf"), SiteBlockedError);
  });

  it("a queued site skipped before its turn never opens a window", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser);
    const a = gate.blocked("https://a.example/1");
    const b = gate.blocked("https://b.example/1");
    await tick();
    gate.skip("b.example");
    fake.windows[0]?.settle("passed");
    assert.deepEqual(await Promise.all([a, b]), [true, false]);
    assert.equal(fake.windows.length, 1);
  });

  it("a session that already passes, from an earlier check, needs no window", async () => {
    const fake = fakeBrowser();
    fake.passed.add("journal.example");
    const gate = new SiteGate(fake.browser);
    assert.equal(await gate.blocked("https://journal.example/a"), true);
    assert.equal(fake.windows.length, 0);
    assert.equal(
      (await gate.client(plain).get("https://journal.example/b")).body,
      "browser:https://journal.example/b",
    );
  });

  it("a work's time limit stops counting while it waits", async () => {
    const limit = pausableLimit(30);
    limit.pause();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(limit.signal.aborted, false, "paused time does not count");
    limit.resume();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(limit.signal.aborted, true);
    limit.stop();
  });
});

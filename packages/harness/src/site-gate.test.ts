import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type HttpClient, type HttpResponse, SiteBlockedError } from "@kinquiria/discovery";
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

  it("what a passed page links to as its full text, or redirects to, goes through the session, on any host", async () => {
    const asked: string[] = [];
    const page = (url: string): HttpResponse => ({
      status: 200,
      headers: {},
      url: url.endsWith("/go") ? "https://files.example/landed" : url,
      body: url.endsWith("/article")
        ? '<meta name="citation_pdf_url" content="https://cdn.example/a.pdf">'
        : `browser:${url}`,
    });
    const browser: BrowserSession = {
      http: {
        async get(url) {
          asked.push(url);
          return page(url);
        },
      },
      async challenge() {
        return "passed";
      },
    };
    const gate = new SiteGate(browser);
    await gate.blocked("https://journal.example/article");
    const client = gate.client(plain);
    // Not linked by any passed page: plain, as before.
    assert.equal(
      (await client.get("https://cdn.example/other.pdf")).body,
      "plain:https://cdn.example/other.pdf",
    );
    await client.get("https://journal.example/article");
    assert.equal(
      (await client.get("https://cdn.example/a.pdf")).body,
      "browser:https://cdn.example/a.pdf",
    );
    // Only that exact address; its host is not passed.
    assert.equal(
      (await client.get("https://cdn.example/b.pdf")).body,
      "plain:https://cdn.example/b.pdf",
    );
    // A passed request that redirects: the address it ended on is the same session's.
    await client.get("https://journal.example/go");
    assert.equal(
      (await client.get("https://files.example/landed")).body,
      "browser:https://files.example/landed",
    );
    assert.equal(
      (await client.get("https://files.example/else")).body,
      "plain:https://files.example/else",
    );
  });

  it("an HTML answer of a passed site that redirects (meta refresh) grants the address it sends to", async () => {
    const browser: BrowserSession = {
      http: {
        async get(url) {
          return url.endsWith("/delivery")
            ? ok('<meta http-equiv="refresh" content="0; url=https://files.example/real.pdf">')
            : ok(`browser:${url}`);
        },
      },
      async challenge() {
        return "passed";
      },
    };
    const gate = new SiteGate(browser);
    await gate.blocked("https://journal.example/delivery");
    const client = gate.client(plain);
    await client.get("https://journal.example/delivery");
    assert.equal(
      (await client.get("https://files.example/real.pdf")).body,
      "browser:https://files.example/real.pdf",
    );
    assert.equal(
      (await client.get("https://files.example/other.pdf")).body,
      "plain:https://files.example/other.pdf",
    );
  });

  it("a page of a site that was not passed grants nothing", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser);
    const linking: HttpClient = {
      get: async () => ok('<meta name="citation_pdf_url" content="https://cdn.example/a.pdf">'),
    };
    const client = gate.client(linking);
    await client.get("https://journal.example/article");
    assert.equal((await client.get("https://cdn.example/a.pdf")).body.startsWith("<meta"), true);
    assert.deepEqual(fake.fetched, []);
  });

  it("the first quiet try asks the plain browser; what follows the pass asks as after a pass", async () => {
    const asked: string[] = [];
    const via = (name: string): HttpClient => ({
      async get(url) {
        asked.push(`${name}:${url}`);
        return ok("page");
      },
    });
    const gate = new SiteGate({
      http: via("quiet"),
      afterPass: via("after"),
      async challenge() {
        return "passed";
      },
    });
    await gate.blocked("https://journal.example/a");
    await gate.client(plain).get("https://journal.example/b");
    assert.deepEqual(asked, ["quiet:https://journal.example/a", "after:https://journal.example/b"]);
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

describe("a publisher profile's hosts are one site (ADR-0070 decision 3)", () => {
  const profiles = [
    { id: "sd", hosts: ["www.sciencedirect.com", "pdf.sciencedirectassets.com", "*.elsevier.com"] },
  ];

  it("a check passed on one host of a profile lets the session serve all its hosts; other hosts stay plain", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser, () => undefined, profiles);
    const asset = gate.blocked("https://pdf.sciencedirectassets.com/a.pdf");
    await tick();
    // The work on the asset host and a work on the page host wait for one window, not two.
    const page = gate.client(plain).get("https://www.sciencedirect.com/science/article/pii/S1");
    await tick();
    assert.equal(fake.windows.length, 1);
    assert.equal(gate.state().showing?.host, "pdf.sciencedirectassets.com");
    assert.equal(gate.state().showing?.waiting, 2);
    // The browser's one session now serves every host of the site.
    for (const host of ["www.sciencedirect.com", "pdf.sciencedirectassets.com"])
      fake.passed.add(host);
    fake.windows[0]?.settle("passed");
    assert.equal(await asset, true);
    assert.equal((await page).body, "browser:https://www.sciencedirect.com/science/article/pii/S1");
    assert.equal(
      (await gate.client(plain).get("https://pdf.sciencedirectassets.com/a.pdf")).body,
      "browser:https://pdf.sciencedirectassets.com/a.pdf",
    );
    // Another host of the profile, given by no page, is the same site: through the session.
    fake.passed.add("linkinghub.elsevier.com");
    assert.equal(
      (await gate.client(plain).get("https://linkinghub.elsevier.com/retrieve/pii/S1")).body,
      "browser:https://linkinghub.elsevier.com/retrieve/pii/S1",
    );
    // A host that is not the profile's stays plain, even on a related name.
    assert.equal(
      (await gate.client(plain).get("https://sciencedirect.com.evil.example/x")).body,
      "plain:https://sciencedirect.com.evil.example/x",
    );
    assert.equal(
      (await gate.client(plain).get("https://elsevier.com/x")).body,
      "plain:https://elsevier.com/x",
    );
  });

  it("skipping the site ends its works on every host of the profile as blocked", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser, () => undefined, profiles);
    const first = gate.blocked("https://www.sciencedirect.com/a");
    const waiting = gate.client(plain).get("https://www.sciencedirect.com/a");
    await tick();
    gate.skip("pdf.sciencedirectassets.com");
    assert.equal(await first, false);
    await assert.rejects(waiting, SiteBlockedError);
    await assert.rejects(
      gate.client(plain).get("https://pdf.sciencedirectassets.com/a.pdf"),
      SiteBlockedError,
    );
  });

  it("a site without a profile keeps its exact-URL grants only", async () => {
    const fake = fakeBrowser();
    const gate = new SiteGate(fake.browser, () => undefined, profiles);
    const blocked = gate.blocked("https://journal.example/a");
    await tick();
    fake.windows[0]?.settle("passed");
    await blocked;
    assert.equal(
      (await gate.client(plain).get("https://cdn.journal.example/x.pdf")).body,
      "plain:https://cdn.journal.example/x.pdf",
    );
  });
});

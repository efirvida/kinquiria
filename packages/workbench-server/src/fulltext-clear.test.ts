import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import { browserOverPort, ClearLooks, readPage, readWhenClear, serveBrowser } from "./browser.js";

const side = (port: import("node:worker_threads").MessagePort) => ({
  postMessage: (message: unknown) => port.postMessage(message),
  onMessage: (callback: (message: unknown) => void) => port.on("message", callback),
});

const check = { html: "<title>Just a moment...</title>", url: "https://journal.example/a" };
const article = { html: "<title>The article</title>", url: "https://journal.example/a" };

test("a page is read once two looks in a row show no check, not on the first", async () => {
  const seen = [check, check, article, article];
  let looks = 0;
  const result = await readWhenClear(async () => seen[looks++], { everyMs: 1, timeoutMs: 1000 });
  assert.equal(result?.clear, true);
  assert.equal(result?.page, article);
  assert.equal(looks, 4);
});

test("a flash of the article between checks does not count as cleared", () => {
  const rule = new ClearLooks();
  assert.deepEqual(
    [article, check, article, article].map((look) => rule.see(look)),
    [false, false, false, true],
  );
});

test("a check that stays comes back as it is when the time is up, never solved", async () => {
  let looks = 0;
  const result = await readWhenClear(
    async () => {
      looks++;
      return check;
    },
    { everyMs: 5, timeoutMs: 40 },
  );
  assert.equal(result?.clear, false);
  assert.equal(result?.page, check);
  assert.ok(looks >= 2 && looks <= 9);
});

test("a page that could not be read at all is no page", async () => {
  const result = await readWhenClear(async () => undefined, { everyMs: 1, timeoutMs: 10 });
  assert.equal(result, undefined);
});

test("a page of a site not passed is read at once, a check as it is: nothing is waited out", async () => {
  let looks = 0;
  const started = Date.now();
  const result = await readPage(
    async () => {
      looks++;
      return check;
    },
    { afterPass: false, everyMs: 50 },
  );
  assert.equal(looks, 1);
  assert.equal(result?.page, check);
  assert.equal(result?.clear, false);
  assert.ok(Date.now() - started < 40);
});

test("after the person's pass, the redirect interstitial is given time to clear, within ten seconds", async () => {
  const seen = [check, check, article, article];
  let looks = 0;
  const result = await readPage(async () => seen[looks++], { afterPass: true, everyMs: 1 });
  assert.equal(result?.clear, true);
  assert.equal(result?.page, article);
  const stuck = await readPage(async () => check, { afterPass: true, everyMs: 1, timeoutMs: 15 });
  assert.equal(stuck?.clear, false);
  assert.equal(stuck?.page, check);
});

test("a request after the person's pass says so over the port; any other does not", async () => {
  const { port1, port2 } = new MessageChannel();
  const flags: (boolean | undefined)[] = [];
  serveBrowser(side(port2), {
    async fetch(url, _binary, _headers, _signal, afterPass) {
      flags.push(afterPass);
      return { status: 200, url, headers: {}, body: "page" };
    },
    challenge: async () => "skipped",
  });
  const browser = browserOverPort();
  browser.attach(side(port1));
  await browser.session.http.get("https://journal.example/quiet");
  await browser.session.afterPass?.get("https://journal.example/after");
  await browser.session.afterPass?.getBytes?.("https://journal.example/a.pdf");
  assert.deepEqual(flags, [false, true, true]);
  port1.close();
  port2.close();
});

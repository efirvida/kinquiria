import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import { recordedHttp } from "@gentle-science/discovery";
import { browserOverPort, serveBrowser, showsCheck } from "./browser.js";
import { withHarness } from "./test-support.js";

const side = (port: MessagePort | import("node:worker_threads").MessagePort) => ({
  postMessage: (message: unknown) => port.postMessage(message),
  onMessage: (callback: (message: unknown) => void) =>
    (port as import("node:worker_threads").MessagePort).on("message", callback),
});

test("the server reaches main's browser over a port: requests and a check window, aborted when skipped", async () => {
  const { port1, port2 } = new MessageChannel();
  const opened: string[] = [];
  serveBrowser(side(port2), {
    async fetch(url, binary) {
      return binary
        ? { status: 200, url, headers: {}, bytes: new Uint8Array([37, 80, 68, 70]) }
        : { status: 200, url, headers: { "content-type": "text/html" }, body: `page ${url}` };
    },
    challenge(url, signal) {
      opened.push(url);
      return new Promise((resolve) => signal.addEventListener("abort", () => resolve("skipped")));
    },
  });
  const browser = browserOverPort();
  // Requests made before the port arrives wait for it.
  const early = browser.session.http.get("https://journal.example/a");
  browser.attach(side(port1));
  assert.equal((await early).body, "page https://journal.example/a");
  const bytes = await browser.session.http.getBytes?.("https://journal.example/a.pdf");
  assert.deepEqual([...(bytes?.bytes ?? [])], [37, 80, 68, 70]);
  const abort = new AbortController();
  const waiting = browser.session.challenge("https://journal.example/check", abort.signal);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(opened, ["https://journal.example/check"]);
  abort.abort();
  assert.equal(await waiting, "skipped");
  port1.close();
  port2.close();
});

test("a page still shows a check by the downloader's own reader", () => {
  assert.equal(showsCheck("<title>Just a moment...</title>", "https://x.example/"), true);
  assert.equal(
    showsCheck('<meta name="citation_pdf_url" content="a.pdf">', "https://x.example/"),
    false,
  );
});

test("a pass meeting a robot check says which site waits for the person, and Skip this site ends its works for them to open", () =>
  withHarness(
    async ({ call, finished, events }) => {
      const { taskId } = await call("library.fullTexts.start", { libraryId: "thesis" });
      // Wait until the task says a site waits for the person.
      let waiting: { host: string; references: number } | undefined;
      for (let i = 0; i < 400 && waiting === undefined; i++) {
        const found = events
          .map(
            (e) =>
              (e.data as { task?: { id: string; waiting?: { host: string; references: number } } })
                .task,
          )
          .find((t) => t?.id === taskId && t.waiting !== undefined);
        waiting = found?.waiting;
        if (waiting === undefined) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(waiting?.host, "doi.org");
      assert.ok((waiting?.references ?? 0) >= 1);
      await call("library.fullTexts.skipSite", { taskId, host: "doi.org" });
      const done = await finished(taskId, "full_texts");
      assert.equal(done.state, "done", JSON.stringify(done));
      assert.equal(done.waiting, undefined, "nothing waits once the site was skipped");
      assert.ok((done.progress?.counts.open_it_yourself ?? 0) >= 1, JSON.stringify(done.progress));
    },
    {
      http: recordedHttp({
        "www.ebi.ac.uk": {
          status: 200,
          headers: {},
          body: JSON.stringify({ resultList: { result: [] } }),
        },
        "doi.org": { status: 403, headers: {}, body: "<title>Just a moment...</title>" },
      }),
      browser: {
        http: recordedHttp({}),
        challenge: (_url, signal) =>
          new Promise((resolve) => signal.addEventListener("abort", () => resolve("skipped"))),
      },
    },
  ));

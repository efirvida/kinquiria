import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type AgentScript, openApp, startLibraryApp, test } from "./library-app.ts";

/**
 * ADR-0015, amendment item 4 (spike step 4): a provider key never reaches what the tests keep.
 * The keys are given the way the app takes them (providers.connect and sources.credentials.set), a scripted agent turn and
 * a discovery search run, and the key is looked for in every trace, aria snapshot, page text, console line, network body
 * and file in the project the test can see. The only place it may be is the credentials file the server owns.
 */
// Built at run time: a trace that carries the test's own source would otherwise hold the key by construction.
const MODEL_KEY = ["KQ", "FAKE", "MODEL", "KEY", "7f3a9c51d2e84b06"].join("-");
const SOURCE_KEY = ["KQ", "FAKE", "SOURCE", "KEY", "b1c4e08a35d97f62"].join("-");
const KEYS = [MODEL_KEY, SOURCE_KEY];

const script: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Looked at the library; nothing to add." } },
    { action: "event", event: { type: "turn_end" } },
  ],
};

const work = {
  id: "https://openalex.org/W9100",
  doi: "https://doi.org/10.5555/secrets.1",
  title: "A paper found with a key",
  publication_year: 2024,
  authorships: [],
  referenced_works: [] as string[],
};

/** Every file under `dir`, except `skip`, whose text holds a key. */
function filesHolding(dir: string, keys: string[], skip: string): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (path === skip) continue;
      const stat = statSync(path, { throwIfNoEntry: false });
      if (stat === undefined) continue;
      if (stat.isDirectory()) walk(path);
      else if (stat.isFile() && stat.size < 64 * 1024 * 1024) {
        const text = readFileSync(path).toString("latin1");
        if (keys.some((key) => text.includes(key))) found.push(path);
      }
    }
  };
  walk(dir);
  return found;
}

/** What a trace archive holds, as one string; the archive is deflated, so it is read through `unzip`. */
function traceText(archive: string): string {
  return execFileSync("unzip", ["-p", archive], { encoding: "latin1", maxBuffer: 512 * 1024 * 1024 });
}

const holding = (text: string) => KEYS.filter((key) => text.includes(key));

/** Everything the page receives from the server, as text: RPC responses and server-sent events. */
async function collectBodies(page: Page): Promise<{ bodies: string[]; requests: string[] }> {
  const bodies: string[] = [];
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()}\n${request.postData() ?? ""}`));
  page.on("response", (response) => {
    if (response.url().endsWith("/rpc") || response.url().includes("/events"))
      void response.text().then((text) => bodies.push(text), () => undefined);
  });
  await page.addInitScript(() => {
    const Native = window.EventSource;
    const seen: string[] = [];
    (window as unknown as { __sse: string[] }).__sse = seen;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        this.addEventListener("message", (event) => seen.push((event as MessageEvent<string>).data));
      }
    };
  });
  return { bodies, requests };
}

// It keeps a trace of its own, to look for the keys in it.
test.use({ trace: "off" });

test("the checker finds a key wherever the test can see one (a control: without it the test below could pass by looking at nothing)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-secrets-control-"));
  try {
    writeFileSync(join(dir, "clean.txt"), "nothing here");
    expect(filesHolding(dir, KEYS, "")).toEqual([]);
    writeFileSync(join(dir, "leak.json"), JSON.stringify({ header: `Bearer ${MODEL_KEY}` }));
    expect(filesHolding(dir, KEYS, "")).toEqual([join(dir, "leak.json")]);
    expect(filesHolding(dir, KEYS, join(dir, "leak.json"))).toEqual([]);
    expect(holding(`x ${SOURCE_KEY} y`)).toEqual([SOURCE_KEY]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a model key and a source key reach no trace, aria snapshot, page text, console line, network body or project file", async ({ page, context }, info) => {
  const asked: string[] = [];
  const app = await startLibraryApp({
    agent: script,
    discoverHttp: {
      async get(url: string) {
        asked.push(url);
        const { hostname, searchParams } = new URL(url);
        const body =
          hostname === "doi.org"
            ? { responseCode: 1 }
            : hostname.includes("crossref")
              ? { status: "ok", message: { "total-results": 0, items: [] } }
              : { meta: { count: 1 }, results: searchParams.get("filter")?.startsWith("doi:") ? [] : [work] };
        return { status: 200, headers: {}, body: JSON.stringify(body) };
      },
    },
  });
  const console_: string[] = [];
  try {
    // The keys are given the way the app takes them.
    await app.call("providers.connect", { id: "anthropic", authMethod: "api_key", credential: { kind: "value", value: MODEL_KEY } });
    await app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: SOURCE_KEY } });
    // The positive control: the store the server owns does hold them, so that "nowhere else" is a statement about something.
    expect(holding(readFileSync(app.credentialsPath, "latin1")).sort()).toEqual([...KEYS].sort());

    await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
    page.on("console", (message) => console_.push(`${message.type()}: ${message.text()}`));
    page.on("pageerror", (error) => console_.push(`pageerror: ${error.message}`));
    const seen = await collectBodies(page);
    const snapshots: string[] = [];
    const texts: string[] = [];
    const record = async () => {
      snapshots.push(await page.locator("body").ariaSnapshot());
      texts.push(await page.evaluate(() => `${document.title}\n${document.body.innerHTML}\n${document.body.innerText}`));
    };

    // A scripted agent turn, from the person's side.
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: "Research session", exact: true }).click();
    await page.getByRole("textbox", { name: "Ask the agent" }).fill("What is in the library?");
    await page.getByRole("textbox", { name: "Ask the agent" }).press("Enter");
    await expect(page.getByRole("region", { name: "Conversation", exact: true }).getByText("Looked at the library; nothing to add.")).toBeVisible();
    await record();

    // A discovery search with a source key set: the key is used for the request, and shown nowhere.
    const found = await app.call("discover.search", { query: "bonded joint", providers: ["openalex"], searchId: "secrets-1" });
    expect(asked.some((url) => url.includes(SOURCE_KEY)), "the key was used for the provider's request, so the run below is not vacuous").toBe(true);
    const details = JSON.stringify([found, await app.call("discover.runs", {}), await app.call("sources.credentials.status", {}).catch(() => undefined), await app.call("settings.get", {}).catch(() => undefined)]);

    for (const route of ["#/discover", "#/discover/works", "#/settings", "#/agent"]) {
      await openApp(page, app, route);
      await page.evaluate(() => document.fonts.ready);
      await record();
    }
    await page.waitForTimeout(200);

    const traceFile = info.outputPath("secrets-trace.zip");
    await context.tracing.stop({ path: traceFile });

    const pageBodies = [...seen.bodies, ...(await page.evaluate(() => (window as unknown as { __sse?: string[] }).__sse ?? []))];
    expect(pageBodies.length, "the page received something to look in").toBeGreaterThan(0);
    expect(holding(pageBodies.join("\n")), "network bodies the page received").toEqual([]);
    expect(holding(seen.requests.join("\n")), "requests the page sent").toEqual([]);
    expect(holding(details), "server answers to the calls the test made").toEqual([]);
    expect(holding(snapshots.join("\n")), "aria snapshots").toEqual([]);
    expect(holding(texts.join("\n")), "page text and markup").toEqual([]);
    expect(holding(console_.join("\n")), "console output").toEqual([]);
    expect(holding(traceText(traceFile)), "the Playwright trace of the whole run").toEqual([]);
    expect(filesHolding(dirname(app.credentialsPath), KEYS, app.credentialsPath), "files the app kept, outside the credentials store").toEqual([]);
  } finally {
    await app.close();
  }
});

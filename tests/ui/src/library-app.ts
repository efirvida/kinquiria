import { copyFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createFixtureProject,
  createWorkbenchServer,
  type FixtureProject,
  scriptAgent,
  serveHttp,
  type WorkbenchServer,
} from "@gentle-science/workbench-server";
import { test as base, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { guardNetwork } from "./network.ts";

/** Every hash route of the app, for the link checks: one pattern, so a new view does not break the others. */
/** An agent script (`{ version: 1, steps }`), typed through the server so that tests need no driver dependency. */
export type AgentScript = Parameters<typeof scriptAgent>[0];

export const APP_ROUTE = /^#\/(library|files|agent|discover|manuscript|map)(\/[\w-]+)*$/;

export const token = "test-token-not-a-secret";
export const rendererDir = `${root}packages/workbench-app/dist/renderer`;
const NOW = new Date("2026-10-25T10:00:00.000Z");

export interface LibraryApp {
  origin: string;
  fixture: FixtureProject;
  server: WorkbenchServer;
  /** Where the server reads provider keys from: a file of its own, so no test reads the person's credentials. */
  credentialsPath: string;
  /** A direct call to the server, bypassing the page. */
  call(method: string, params: object): Promise<unknown>;
  /** Writes `count` distinct PDFs under `<project>/<folder>`, so an import has time to be cancelled. */
  bigFolder(folder: string, count: number): Promise<void>;
  close(): Promise<void>;
}

/**
 * A fresh deterministic project, a server over it, and the built renderer served over HTTP.
 * With an `agent` script the server replays it for every session; without one the agent is unavailable.
 */
export async function startLibraryApp(options: { agent?: AgentScript } = {}): Promise<LibraryApp> {
  const dir = await mkdtemp(join(tmpdir(), "wb-library-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const credentialsPath = join(dir, "credentials.json");
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    env: {},
    credentialsPath,
    ...(options.agent ? { agent: scriptAgent(options.agent) } : {}),
  });
  const http = await serveHttp(server, { staticDir: rendererDir, token });
  let counter = 0;
  return {
    origin: http.origin,
    fixture,
    server,
    credentialsPath,
    async call(method, params) {
      const response = await server.handle({ id: `t${++counter}`, method, params });
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    async bigFolder(folder, count) {
      const target = join(fixture.projectDir, folder);
      await mkdir(target, { recursive: true });
      for (let index = 0; index < count; index++) {
        const file = join(target, `copy-${String(index).padStart(3, "0")}.pdf`);
        copyFileSync(join(fixture.papers, "new-a.pdf"), file);
        // Trailing bytes after %%EOF are ignored by readers and make every file's hash distinct.
        writeFileSync(file, `\n% copy ${index}\n`, { flag: "a" });
      }
    },
    async close() {
      await http.close();
      await server.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export const test = base.extend<{ app: LibraryApp; agent: AgentScript | undefined }>({
  /** The script the agent replays; set it with `test.use({ agent })`. No script: the agent is unavailable. */
  agent: [undefined, { option: true }],
  app: async ({ agent }, use) => {
    const app = await startLibraryApp(agent ? { agent } : {});
    try {
      await use(app);
    } finally {
      await app.close();
    }
  },
});

export interface Watch {
  errors: string[];
  forbidden: string[];
  failed: string[];
}

/** Collect console errors, uncaught errors, failed requests and anything outside the origin. */
export async function watch(page: Page, origin: string): Promise<Watch> {
  const seen: Watch = { errors: [], forbidden: [], failed: [] };
  await guardNetwork(page.context(), origin, seen.forbidden);
  page.context().on("weberror", (error) => seen.errors.push(error.error().message));
  page.on("console", (message) => {
    if (message.type() === "error") seen.errors.push(message.text());
  });
  page.on("requestfailed", (request) =>
    seen.failed.push(`${request.url()}: ${request.failure()?.errorText}`),
  );
  page.on("response", (response) => {
    if (response.status() >= 400) seen.failed.push(`${response.status()} ${response.url()}`);
  });
  return seen;
}

/**
 * Open the app on a hash route; the token stays available to the transport across hash changes.
 * A route other than the default is the first page loaded, so that no other view asks the server
 * for anything on the way there.
 */
export async function openApp(page: Page, app: LibraryApp, route = "#/library"): Promise<void> {
  if (route === "#/library") {
    await page.goto(`${app.origin}/index.html#token=${token}`, { waitUntil: "load" });
  } else {
    // The transport keeps the token in sessionStorage, so the hash can be the route alone.
    await page.addInitScript((value) => sessionStorage.setItem("workbench.token", value), token);
    await page.goto(`${app.origin}/index.html${route}`, { waitUntil: "load" });
  }
  // The event stream never lets the network go idle, so wait for the connection instead.
  await page
    .getByRole("status")
    .filter({ hasText: /^Connected/ })
    .waitFor();
}

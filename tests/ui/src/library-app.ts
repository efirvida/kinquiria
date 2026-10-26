import { copyFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fetchProviderNetwork } from "../../../packages/workbench-server/src/providers.ts";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createFixtureProject,
  createWorkbenchServer,
  type FixtureProject,
  type Kernel,
  type NbOutput,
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

export const APP_ROUTE = /^#\/(library|files|agent|discover|manuscript|map|notebook|settings)(\/[\w-]+)*$/;

/** A 1×1 transparent PNG, for an image output. */
export const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A kernel for tests that runs nothing: what a cell prints is chosen by words in its source, so a
 * test picks the outcome by the cell it runs. No process, no Python.
 *   `import pandas`  prints a line, then a table result (the fixture's first code cell)
 *   `polyfit`        prints a line, then raises a ValueError (the fixture's second code cell)
 *   `WAIT`           prints a line and then waits until it is cancelled
 *   `HTML`           shows a text/html output that carries markup which must never run
 *   `PLOT`           shows a PNG with a text/plain alternative
 *   anything else    prints `ok`
 */
export const fakeKernel: Kernel = {
  language: "python",
  async *run(source, signal) {
    const stream = (text: string): NbOutput => ({ output_type: "stream", name: "stdout", text });
    await pause(5);
    if (source.includes("WAIT")) {
      yield stream("waiting\n");
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      return;
    }
    if (source.includes("HTML")) {
      yield {
        output_type: "display_data",
        metadata: {},
        data: { "text/html": '<b id="injected">bold</b><img src="x" onerror="window.__ran = 1">' },
      };
      return;
    }
    if (source.includes("PLOT")) {
      yield {
        output_type: "display_data",
        metadata: {},
        data: { "image/png": TINY_PNG, "text/plain": ["<Figure size 1x1>"] },
      };
      return;
    }
    if (source.includes("import pandas")) {
      yield stream("reading coupons\n");
      await pause(5);
      yield {
        output_type: "execute_result",
        execution_count: 1,
        metadata: {},
        data: { "text/plain": "   coupon  cycles\n0     C01   12000" },
      };
      return;
    }
    if (source.includes("polyfit")) {
      yield stream("fitting\n");
      await pause(5);
      yield {
        output_type: "error",
        ename: "ValueError",
        evalue: "cycles must be positive",
        traceback: ["Traceback (most recent call last):", "ValueError: cycles must be positive"],
      };
      return;
    }
    yield stream("ok\n");
  },
};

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
export async function startLibraryApp(
  options: { agent?: AgentScript; kernel?: Kernel; settingsParity?: boolean } = {},
): Promise<LibraryApp> {
  const dir = await mkdtemp(join(tmpdir(), "wb-library-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const credentialsPath = join(dir, "credentials.json");
  // Only Settings parity opts into a real loopback transport; all other fixtures stay offline.
  const fake = options.settingsParity ? createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url?.includes("unreachable")) { response.writeHead(503); response.end("{}"); return; }
    response.end(JSON.stringify({ data: [
      { id: "claude-sonnet", name: "Claude Sonnet 5.5", context_length: 200000 },
      { id: "claude-opus", name: "Claude Opus 5.5", context_length: 200000 },
      { id: "claude-haiku", name: "Claude Haiku 5.5", context_length: 200000 },
      { id: "qwen3", name: "Qwen 3.6", context_length: 128000 },
    ] }));
  }) : undefined;
  if (fake) await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
  const address = fake?.address();
  const fakeOrigin = address && typeof address !== "string" ? `http://127.0.0.1:${address.port}` : undefined;
  // The settings-providers mockup draws one loaded and one failed plugin; the loader below fails any path ending "broken".
  if (options.settingsParity) {
    await writeFile(join(dir, "user-data", "plugins.json"), JSON.stringify({ paths: ["/home/ana/pi-plugins/acme/index.js", "/home/ana/pi-plugins/old/index.js"] }));
  }
  // plugins.detect looks for a program on PATH and a package where Pi installs packages: give it a "claude" program
  // and the bridge package inside the temporary directory, so the Claude Code row is ready and nothing real is read.
  const bridge = join(dir, "agent", "npm", "node_modules", "@vanillagreen", "pi-claude-bridge");
  await mkdir(bridge, { recursive: true });
  await writeFile(join(bridge, "package.json"), JSON.stringify({ name: "@vanillagreen/pi-claude-bridge" }));
  await mkdir(join(dir, "bin"), { recursive: true });
  await writeFile(join(dir, "bin", "claude"), "#!/bin/sh\n");
  await chmod(join(dir, "bin", "claude"), 0o755);
  const network = fetchProviderNetwork();
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    env: { PATH: join(dir, "bin"), PI_CODING_AGENT_DIR: join(dir, "agent") },
    credentialsPath,
    // A plugin loader that runs no code: any path adds the provider "Acme AI", a path ending in "broken" fails to load.
    pluginLoader: async (paths) => paths.some((p) => p.endsWith("broken") || p.endsWith("old/index.js"))
      ? { entries: [], errors: [{ path: paths[0]!, message: "The plugin could not be loaded." }] }
      : { entries: [{ id: "acme", name: "Acme AI", apiKey: true, signIn: undefined, baseUrl: undefined, models: [] }], errors: [] },
    ...(fakeOrigin ? { providerNetwork: {
      online: () => true,
      test: (config, key) => network.test({ ...config, id: "compatible", baseUrl: `${fakeOrigin}${config.id === "ollama" ? "/unreachable" : ""}` }, key),
      models: (config, key) => network.models({ ...config, id: "compatible", baseUrl: fakeOrigin }, key),
    } } : {}),
    ...(options.agent ? { agent: scriptAgent(options.agent) } : {}),
    ...(options.kernel ? { kernel: options.kernel } : {}),
  });
  if (options.settingsParity) {
    const seed = async (method: string, params: object) => {
      const answer = await server.handle({ id: "parity-seed", method, params });
      if (!answer.ok) throw new Error(JSON.stringify(answer.error));
    };
    for (const id of ["anthropic", "openrouter"]) {
      await seed("providers.connect", { id, authMethod: "api_key", credential: { kind: "value", value: "offline-parity-fake-key" } });
      await seed("providers.refreshModels", { id });
    }
    await seed("providers.connect", { id: "ollama", authMethod: "local", baseUrl: `${fakeOrigin}/unreachable` });
    await seed("providers.test", { id: "ollama" });
    for (const name of ["IEEE_XPLORE_API_KEY", "WOS_API_KEY"]) await seed("sources.credentials.set", { name, credential: { kind: "value", value: "offline-source-fake-key" } });
    await seed("settings.set", { scope: "project", key: "packages.cranBioconductor", value: true });
    await seed("settings.set", { scope: "project", key: "notifications.quietHours", value: { enabled: true, start: "22:00", end: "07:00", days: [1,2,3,4,5] } });
    await seed("settings.set", { scope: "project", key: "notifications.longTaskMinutes", value: 5 });
    await seed("settings.set", { scope: "user", key: "sources.contactEmail", value: "researcher@lab.example" });
    for (const kind of ["writing", "code_verification"]) await seed("routing.set", { scope: "project", kind, model: { provider: "anthropic", id: "claude-opus", family: "claude" } });
  }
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
      if (fake) await new Promise<void>((resolve, reject) => fake.close((error) => error ? reject(error) : resolve()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export const test = base.extend<{
  app: LibraryApp;
  agent: AgentScript | undefined;
  kernel: Kernel | undefined;
}>({
  /** The script the agent replays; set it with `test.use({ agent })`. No script: the agent is unavailable. */
  agent: [undefined, { option: true }],
  /** The kernel notebooks run on; set it with `test.use({ kernel: fakeKernel })`. None: a run says there is no kernel. */
  kernel: [undefined, { option: true }],
  app: async ({ agent, kernel }, use, info) => {
    const app = await startLibraryApp({
      settingsParity: info.title.startsWith("parity Settings"),
      ...(agent ? { agent } : {}),
      ...(kernel ? { kernel } : {}),
    });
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

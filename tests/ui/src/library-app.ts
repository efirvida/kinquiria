import { scanEngine, serveScanData } from "../../../packages/workbench-server/dist/scan-fixture.js";
import { serveZotero, type ZoteroLibrary } from "../../../packages/workbench-server/dist/zotero-fixture.js";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fetchProviderNetwork } from "../../../packages/workbench-server/src/providers.ts";
import { serveFakeEngramRelease, serveFakeLtexRelease } from "../../../packages/workbench-server/src/managed-tool-fake.ts";
import { type FakeMode, type FakeRelease, serveFakeRelease } from "../../../packages/workbench-server/src/tectonic-fake.ts";
import type { PackagePort } from "../../../packages/workbench-server/src/plugins.ts";
import { chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { installFakeCluster } from "../../../packages/workbench-server/test-fixtures/install-fake-cluster.mjs";
import { installFakeColab } from "../../../packages/workbench-server/test-fixtures/install-fake-colab.mjs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  createFixtureProject,
  type FakeEngram,
  fakeEngram,
  createWorkbenchServer,
  type FixtureProject,
  type Kernel,
  type NbOutput,
  scriptAgent,
  serveHttp,
} from "@kinquiria/workbench-server";
import { test as base, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { fakePixi, type FakePixiOptions, fetchChanneldata } from "./fake-pixi.ts";
import { guardNetwork } from "./network.ts";
import { osRelease } from "./startup-electron.ts";
import { recordRun, judge, recordExpansion } from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";

/** Every hash route of the app, for the link checks: one pattern, so a new view does not break the others. */
/** An agent script (`{ version: 1, steps }`), typed through the server so that tests need no driver dependency. */
export type AgentScript = Parameters<typeof scriptAgent>[0];
export type PanelModels = ReturnType<typeof scriptAgent>["openModels"];
/** A script for each session, in the order they are made; the last one serves the sessions after it. "works on" never ends, "ends soon" works for a second. */
export interface AgentScripts {
  readonly each: readonly (AgentScript | "works on" | "ends soon")[];
  /** The models that sit on a panel of reviewers (ADR-0079). */
  readonly openModels?: PanelModels;
}
function agentOf(given: AgentScript | AgentScripts): ReturnType<typeof scriptAgent> {
  if (!("each" in given)) return scriptAgent(given);
  const agents = given.each.map((script): ReturnType<typeof scriptAgent> => {
    if (typeof script === "object") return scriptAgent(script);
    const { createDriver } = scriptAgent({ version: 1, steps: [] });
    return {
      createDriver: async (...options) => {
        const driver = await createDriver(...options);
        driver.prompt = () => new Promise((done) => { if (script === "ends soon") setTimeout(done, 1000); });
        return driver;
      },
    };
  });
  let made = 0;
  return {
    createDriver: (...options) => agents[Math.min(made++, agents.length - 1)]!.createDriver(...options),
    ...(given.openModels === undefined ? {} : { openModels: given.openModels }),
  };
}

export const APP_ROUTE = /^#\/(library|files|agent|discover|manuscript|map|notes|notebook|environments|computers|kept-results|deposit|reader|start|ledger|settings)(\/[\w-]+)*(\?[^#]*)?$/;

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
 *   `HTML`           shows a text/html output that carries markup which must never run in the application's page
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
/** The built window; another build of it can be tried while a long run uses this one. */
export const rendererDir = process.env.UI_RENDERER_DIR ?? `${root}packages/workbench-app/dist/renderer`;
const NOW = new Date("2026-10-25T10:00:00.000Z");

interface ScanStandIn {
  /** It reads when this is over. */
  waits?: Promise<void> | undefined;
  /** It cannot read, for this reason. */
  fails?: string | undefined;
}

export interface LibraryApp {
  origin: string;
  fixture: FixtureProject;
  server: ReturnType<typeof createWorkbenchServer>;
  /** The Zotero of this computer: closed until a test opens it, and never the real one. */
  zotero: ZoteroLibrary;
  /** The trash of the system: a folder of the test, which can refuse what it is given. */
  trash: { readonly folder: string; refuses: boolean };
  /** What the stand-in that reads scans does: nothing set, it reads three lines on every page. */
  scan: ScanStandIn;
  /** Where the server reads provider keys from: a file of its own, so no test reads the person's credentials. */
  credentialsPath: string;
  /** How the fake pixi behaves from now on: a test makes an environment first and has the next one fail or take long. */
  pixi: FakePixiOptions;
  /** The path where pixi is looked for; a test removes it to have a computer without pixi. */
  pixiPath: string;
  /** The stand-in cluster that every `ssh` of the application reaches (install-fake-cluster.mjs). */
  cluster: string;
  /** What the agent remembers: nothing at first, kept in this process and never the person's. */
  memory: FakeEngram;
  /** A direct call to the server, bypassing the page. */
  call(method: string, params: object): Promise<unknown>;
  /** The stand-in Tectonic release, when the app was started with one. */
  tectonic: FakeRelease | undefined;
  /** The stand-in LTeX+ release, when the app was started with one. */
  ltex: FakeRelease | undefined;
  /** Writes `count` distinct PDFs under `<project>/<folder>`, so an import has time to be cancelled. */
  bigFolder(folder: string, count: number): Promise<void>;
  close(): Promise<void>;
}

/**
 * A fresh deterministic project, a server over it, and the built renderer served over HTTP.
 * With an `agent` script the server replays it for every session; without one the agent is unavailable.
 */
export async function startLibraryApp(
  options: { tectonic?: FakeMode; ltex?: FakeMode; engram?: FakeMode; agent?: AgentScript | AgentScripts; kernel?: Kernel; python?: string; environments?: { failAdd?: string; delayMs?: number } | true; pluginProvider?: boolean; settingsParity?: boolean; claudeOnly?: boolean; pluginsOnline?: boolean; discoverOnline?: boolean; now?: () => Date; savedWatch?: Parameters<typeof createWorkbenchServer>[0]["savedWatch"]; discoverHttp?: Parameters<typeof createWorkbenchServer>[0]["http"]; browser?: Parameters<typeof createWorkbenchServer>[0]["browser"] } = {},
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
      ...(options.claudeOnly ? [] : [{ id: "qwen3", name: "Qwen 3.6", context_length: 128000 }]),
    ] }));
  }) : undefined;
  if (fake) await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
  const address = fake?.address();
  const fakeOrigin = address && typeof address !== "string" ? `http://127.0.0.1:${address.port}` : undefined;
  // The app's own plugin packages, in memory: nothing is downloaded and no plugin code runs. The settings-providers
  // mockup draws one loaded and one failed plugin, so the parity fixture starts with those installed, and one whose provider has no key yet.
  const oldFolder = join(dir, "plugins", "old-provider");
  const installed: { source: string; installedPath: string | undefined }[] = [];
  if (options.settingsParity) {
    await mkdir(oldFolder, { recursive: true });
    await writeFile(join(oldFolder, "package.json"), JSON.stringify({ name: "old-provider" }));
    installed.push(
      { source: "npm:pi-acme-provider", installedPath: "/plugins/acme-provider" },
      { source: "npm:lab-gateway", installedPath: "/plugins/lab-gateway" },
      { source: "npm:old-provider", installedPath: oldFolder },
    );
  }
  const registry = [
    { name: "pi-acme-provider", version: "1.0.0", description: "Acme AI provider for Pi" },
    { name: "pi-example-gateway", version: "0.4.2", description: "A gateway to several providers, Acme among them" },
    ...Array.from({ length: 8 }, (_, at) => ({ name: `pi-acme-theme-${at + 1}`, version: "1.0.0", description: "Colours", addsModels: false })),
  ];
  const acme = { id: "acme", name: "Acme AI", apiKey: true, signIn: undefined, baseUrl: undefined, models: [] };
  const lab = { ...acme, id: "lab-gateway", name: "Lab Gateway" };
  const packages: PackagePort = {
    any: () => installed.length > 0,
    list: async () => [...installed],
    addLocal: async (path) => { installed.push({ source: path, installedPath: path }); },
    install: async (source) => {
      if (source.includes("example-gateway")) throw new Error("npm error code E404\nnpm error 404 Not Found");
      installed.push({ source, installedPath: `/plugins/${source.replace(/^npm:/, "")}` });
    },
    remove: async (source) => { installed.splice(0, installed.length, ...installed.filter((p) => p.source !== source)); },
    search: async (query) => registry.filter((r) => r.name.includes(query.toLowerCase()) || r.description.toLowerCase().includes(query.toLowerCase())),
    load: async (paths) => paths.some((p) => p.includes("old-provider"))
      ? { entries: [], errors: [{ path: paths[0]!, message: "Cannot find module “undici”" }] }
      : { entries: [paths.some((p) => p.includes("lab-gateway")) ? lab : acme], errors: [] },
  };
  // plugins.detect looks for the "claude" program on PATH: give it one in the temporary directory.
  await mkdir(join(dir, "bin"), { recursive: true });
  await writeFile(join(dir, "bin", "claude"), "#!/bin/sh\n");
  await chmod(join(dir, "bin", "claude"), 0o755);
  // What is sent to another computer is packed with the tar of this one.
  if (existsSync("/usr/bin/tar")) await symlink("/usr/bin/tar", join(dir, "bin", "tar"));
  if (existsSync("/usr/bin/ssh-keygen")) await symlink("/usr/bin/ssh-keygen", join(dir, "bin", "ssh-keygen"));
  const cluster = join(dir, "cluster");
  const network = fetchProviderNetwork();
  // The managed Tectonic's release: a stand-in on 127.0.0.1, named in the server's own environment (the page cannot reach it).
  const release: FakeRelease | undefined = options.tectonic === undefined ? undefined : await serveFakeRelease(options.tectonic);
  // The LTeX+ release likewise.
  const ltexRelease: FakeRelease | undefined = options.ltex === undefined ? undefined : await serveFakeLtexRelease(options.ltex);
  // With a release of Engram the memory is the one that the application brings and runs; without it, the stand-in in memory.
  const engramRelease: FakeRelease | undefined = options.engram === undefined ? undefined : await serveFakeEngramRelease(options.engram);
  const pixiOptions: FakePixiOptions = options.environments === undefined || options.environments === true ? {} : { ...options.environments };
  const memory = fakeEngram();
  const zotero: ZoteroLibrary = { open: false, allowed: true, items: [], collections: [] };
  const zoteroServer = await serveZotero(zotero);
  const scan: ScanStandIn = {};
  const scanData = await serveScanData();
  const reads = await scanEngine()();
  const trash = { folder: join(dir, "trash"), refuses: false };
  const server = createWorkbenchServer({
    ...(engramRelease === undefined ? { memory } : {}),
    scanEngine: async () => ({
      version: reads.version,
      recognise: async (request) => {
        if (scan.fails !== undefined) throw new Error(scan.fails);
        await scan.waits;
        return reads.recognise(request);
      },
    }),
    projectDir: fixture.projectDir,
    outsideCommand: ["/opt/Kinquiria.AppImage", "mcp", "/home/ana/fatigue"],
    registry: fixture.registry,
    now: options.now ?? (() => NOW),
    ...(options.savedWatch ? { savedWatch: options.savedWatch } : {}),
    env: { PATH: join(dir, "bin"), WORKBENCH_OS_RELEASE: await osRelease(dir), ...scanData.env, ...(release?.env ?? {}), ...(ltexRelease?.env ?? {}), ...(engramRelease?.env ?? {}), KINQUIRIA_ZOTERO: zoteroServer.origin, KINQUIRIA_SSH: installFakeCluster(cluster), KINQUIRIA_COLAB: installFakeColab(join(cluster, "colab")), KINQUIRIA_COLAB_SSH: join(cluster, "colab", "colab-ssh") },
    credentialsPath,
    packages,
    ...(options.discoverOnline ? { http: { get: async () => ({ status: 200, headers: {}, body: JSON.stringify({ results: [{ id: "https://openalex.org/W100", doi: "https://doi.org/10.5555/discover.online", title: "Online fixture paper", publication_year: 2023, authorships: [] }] }) }) } } : {}),
    ...(options.discoverHttp ? { http: options.discoverHttp } : {}),
    ...(options.browser ? { browser: options.browser } : {}),
    trash: async (path) => {
      if (trash.refuses) throw new Error("no trash");
      await mkdir(trash.folder, { recursive: true });
      await rename(path, join(trash.folder, basename(path)));
    },
    ...(fakeOrigin ? { providerNetwork: {
      online: () => true,
      test: (config, key) => network.test({ ...config, id: "compatible", baseUrl: `${fakeOrigin}${config.id === "ollama" ? "/unreachable" : ""}` }, key),
      models: (config, key) => network.models({ ...config, id: "compatible", baseUrl: fakeOrigin }, key),
    } } : options.pluginsOnline ? { providerNetwork: { ...network, online: () => true } } : {}),
    ...(options.agent ? { agent: agentOf(options.agent) } : {}),
    ...(options.kernel ? { kernel: options.kernel } : {}),
    ...(options.python ? { pythonKernel: { python: options.python } } : {}),
    // The kernel that runs in the person's environment, made by a pixi that needs no network.
    ...(options.environments
      ? (() => {
          const pixi = fakePixi(pixiOptions);
          writeFileSync(join(dir, "pixi"), "");
          return {
            pythonKernel: {},
            environments: { exec: pixi.exec, env: { KINQUIRIA_PIXI: join(dir, "pixi") }, home: dir, fetchJson: fetchChanneldata, fetchPixi: async () => writeFileSync(join(dir, "pixi"), "") },
          };
        })()
      : {}),
  });
  if (options.settingsParity) {
    const seed = async (method: string, params: object) => {
      const answer = await server.handle({ id: "parity-seed", method, params });
      if (!answer.ok) throw new Error(JSON.stringify(answer.error));
    };
    for (const id of ["anthropic", "openrouter", ...(options.pluginProvider ? ["acme"] : [])]) {
      await seed("providers.connect", { id, authMethod: "api_key", credential: { kind: "value", value: "offline-parity-fake-key" } });
      await seed("providers.refreshModels", { id });
    }
    await seed("providers.connect", { id: "ollama", authMethod: "local", baseUrl: `${fakeOrigin}/unreachable` });
    await seed("providers.test", { id: "ollama" });
    for (const name of ["IEEE_XPLORE_API_KEY"]) await seed("sources.credentials.set", { name, credential: { kind: "value", value: "offline-source-fake-key" } });
    await seed("settings.set", { scope: "user", key: "notifications.quietHours", value: { enabled: true, start: "22:00", end: "07:00", days: [1,2,3,4,5] } });
    await seed("settings.set", { scope: "project", key: "notifications.longTaskMinutes", value: 5 });
    await seed("settings.set", { scope: "user", key: "sources.contactEmail", value: "researcher@lab.example" });
  }
  const http = await serveHttp(server, { staticDir: rendererDir, token });
  let counter = 0;
  return {
    trash,
    origin: http.origin,
    fixture,
    server,
    zotero,
    scan,
    credentialsPath,
    pixi: pixiOptions,
    pixiPath: join(dir, "pixi"),
    cluster,
    memory,
    tectonic: release,
    ltex: ltexRelease,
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
      await zoteroServer.close();
      await scanData.close();
      await release?.close();
      await ltexRelease?.close();
      await engramRelease?.close();
      if (fake) await new Promise<void>((resolve, reject) => fake.close((error) => error ? reject(error) : resolve()));
      // A write that was on its way when the server closed (the index of the vocabulary) can still land in the folder.
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

export const test = base.extend<{
  app: LibraryApp;
  agent: AgentScript | AgentScripts | undefined;
  kernel: Kernel | undefined;
  /** A real Python with ipykernel, for the specs tagged @real. */
  python: string | undefined;
  environments: { failAdd?: string; delayMs?: number } | true | undefined;
  /** How the stand-in Tectonic release behaves; set it with `test.use({ tectonic: "slow" })`. None: the page uses the real release URL (never reached). */
  tectonic: FakeMode | undefined;
  /** How the stand-in LTeX+ release behaves; set it with `test.use({ ltex: "slow" })`. None: the page uses the real release URL (never reached). */
  ltex: FakeMode | undefined;
  /** How the stand-in Engram release behaves; set it with `test.use({ engram: "good" })`. None: the memory of the agent is a stand-in in this process. */
  engram: FakeMode | undefined;
  /** `real`: the server's clock runs, for what waits and takes time. It stands still without it. */
  clock: "real" | undefined;
}>({
  /** The script the agent replays; set it with `test.use({ agent })`. No script: the agent is unavailable. */
  agent: [undefined, { option: true }],
  /** The kernel notebooks run on; set it with `test.use({ kernel: fakeKernel })`. None: a run says there is no kernel. */
  kernel: [undefined, { option: true }],
  python: [undefined, { option: true }],
  /** Notebooks run in an environment the person creates with a pixi that needs no network; `true` or its options. */
  environments: [undefined, { option: true }],
  tectonic: [undefined, { option: true }],
  ltex: [undefined, { option: true }],
  engram: [undefined, { option: true }],
  clock: [undefined, { option: true }],
  app: async ({ page, agent, kernel, python, environments, tectonic, ltex, engram, clock }, use, info) => {
    const app = await startLibraryApp({
      pluginProvider: /^(parity Settings|Models with providers)/.test(info.title),
      settingsParity: /^parity (Settings|reviewer-panel)/.test(info.title) || /^parity (agent|notebook grounded)/.test(info.title) || info.title.startsWith("Models with providers"),
      // agent.html draws the three models of one provider.
      claudeOnly: /^parity (agent|notebook grounded)/.test(info.title),
      pluginsOnline: info.title.startsWith("Provider plugins"),
      // The Analysis place runs its notebooks in an environment of the fake pixi, whose interpreter is a real process (fake-python.ts).
      ...(/^parity (environments|notebook|script|Settings notebooks|files manuscript methods)/.test(info.title) ? { environments: true as const } : {}),
      ...(agent ? { agent } : {}),
      ...(kernel ? { kernel } : {}),
      ...(python ? { python } : {}),
      ...(environments ? { environments } : {}),
      // The managed Tectonic's states (settings-latex.html) each need the release to behave one way.
      ...(/^parity Settings latex managed/.test(info.title) ? { tectonic: "good" as const } : {}),
      ...(tectonic ? { tectonic } : {}),
      // The grammar section's states (settings-latex.html, g=) each need the LTeX+ release to behave one way.
      ...(/^parity Settings (latex|about)/.test(info.title) ? { ltex: "good" as const } : {}),
      ...(ltex ? { ltex } : {}),
      ...(engram ? { engram } : {}),
      ...(clock === "real" ? { now: () => new Date() } : {}),
    });
    try {
      await use(app);
    } finally {
      // A call that a test answers can still be on its way: with no server it would fail a test that has passed.
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await app.close();
    }
  },
});

/** Stored through the same append-only helpers as the server, never a second fixture record shape. */
export function seedDiscover(app: LibraryApp, query = '("cohesive zone model" OR "CZM" OR "S–N curve") AND "variable amplitude loading" AND ("adhesive joint" OR "bonded joint") NOT "bolted joint"', withRejected = false, keywordChoices = false, sessionId?: string) {
  const titles = [
    "Cohesive-zone calibration under spectrum loading in joints",
    "Nonlinear damage accumulation in adhesively bonded T-joints",
    "Mode-mixity effects on fatigue delamination in bonded laminates",
    "Rainflow counting versus cycle-block approaches for variable-amplitude joint tests",
    "Residual strength of bonded repairs after block loading",
    "Machine-learning surrogate for S–N curves of adhesive joints",
    "Spectrum fatigue testing of single-lap joints: round-robin results",
    "Fatigue of bolted composite joints under random loading",
    "Thermal fatigue of solder joints in power electronics",
  ];
  const venues = ["Int. J. Fatigue", "Eng. Struct.", "Compos. Part B", "Fatigue Fract. Eng. M.", "Int. J. Adhes. Adhes.", "Comput. Mater. Sci.", "Exp. Mech.", "Compos. Struct.", "Microelectron. Reliab."];
  const years = [2023, 2023, 2022, 2018, 2020, 2024, 2021, 2021, 2022];
  const payload = JSON.stringify({ results: titles.map((title, i) => ({ id: `https://openalex.org/W${i + 1}`, doi: `https://doi.org/10.5555/discover.${i + 1}`, title, publication_year: years[i], authorships: [], primary_location: { source: { display_name: venues[i] }, ...(i === 0 ? { landing_page_url: "https://journals.example.org/ijf/107001" } : {}) }, ...(i === 0 ? { abstract_inverted_index: { The: [0], calibration: [1], of: [2], cohesive: [3], zone: [4], parameters: [5] } } : {}) })) });
  const parsed = ingestProviderJson(payload, { provider: "openalex" });
  const entries = parsed.entries.map((entry, index) => keywordChoices && [0, 3].includes(index)
    ? { ...entry, fields: { ...entry.fields, keywords: ["fatigue", "C++", "café"] } } : entry);
  const works = entries.map((entry, index) => ({ ...(withRejected && index === 1 ? { doiStatus: "unverified" as const } : {}), ...(entry.fields.abstract ? { abstract: entry.fields.abstract } : {}), title: entry.fields.title as string, doi: entry.fields.doi as string, year: String(years[index]), venue: venues[index]!, provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }));
  const run = recordRun(app.fixture.projectDir, { ...(sessionId === undefined ? {} : { sessionId }), ...(withRejected ? { rejected: [
    { title: "Adaptive fatigue envelopes for bonded joints", year: "2021", venue: "J. Adhes. Sci. Technol.", doi: "10.1000/not-registered", provider: "openalex", reason: "doi_not_found" as const },
    { title: "Fatigue limits of hybrid bonded joints", year: "2022", doi: "10.1000/also-not-registered", provider: "openalex", reason: "doi_not_found" as const },
  ] } : {}), ts: new Date().toISOString(), origin: "agent", question: "Which fatigue models are validated for bonded composite joints under variable-amplitude loading?", model: "test-model", queries: ["\"fatigue model\"", query, '"rainflow counting"'].map((text, i) => ({ query: text, ...(i === 2 ? {} : { yearFrom: 2015 }), yearTo: 2026, providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: i === 1 ? works.length : 0 }], works: i === 1 ? works : [] })) });
  run.keys.forEach((key, index) => {
    if (index === 6) return;
    const verdict = index < 4 ? "relevant" : index < 6 ? "unclear" : "not_relevant";
    judge(app.fixture.projectDir, key, { by: "agent", verdict, reason: "Fixture proposal", packet: "titles_only", model: "test-model", ts: new Date().toISOString() });
    if ([2, 5, 7].includes(index)) judge(app.fixture.projectDir, key, { by: "person", verdict, reason: "Fixture judgment", ts: new Date().toISOString() });
  });
  recordExpansion(app.fixture.projectDir, { ts: new Date().toISOString(), direction: "both", depth: 1, budget: 500, used: 420, seeds: 187, stoppedBy: "budget", candidates: run.keys.map((key, i) => ({ key, citedBy: 9 - i, cites: i === 1 ? 2 : 0, depth: 1 })) });
  return run;
}

/**
 * The desktop preload's bridge (packages/workbench-app/src/renderer/transport.ts): the same `request`
 * and `subscribe`, with the system's dialogs answering what `answers` says for each. The browser build has no chooser,
 * so this stands in for Electron only; every other method still reaches the real server over /rpc.
 */
export async function standInDesktop(page: Page, answers: Record<string, string | null>): Promise<void> {
  await page.addInitScript(
    ({ token, answers }) => {
      sessionStorage.setItem("workbench.token", token);
      let counter = 0;
      const listeners = new Set<(event: unknown) => void>();
      let source: EventSource | undefined;
      (window as unknown as { workbench: unknown }).workbench = {
        async request(method: string, params: unknown) {
          if (method in answers) return answers[method];
          const response = await fetch("/rpc", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ id: `d${++counter}`, method, params }),
          });
          const message = await response.json();
          if (message.ok) return message.result;
          throw message.error;
        },
        subscribe(listener: (event: unknown) => void) {
          listeners.add(listener);
          if (!source) {
            source = new EventSource(`/events?token=${encodeURIComponent(token)}`);
            source.onmessage = (message: MessageEvent<string>) => {
              const event: unknown = JSON.parse(message.data);
              for (const each of [...listeners]) each(event);
            };
          }
          return () => {
            listeners.delete(listener);
          };
        },
      };
    },
    { token, answers },
  );
}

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
  // The transport keeps the token in sessionStorage, so the hash can be the route alone.
  await page.addInitScript((value) => sessionStorage.setItem("workbench.token", value), token);
  await page.goto(`${app.origin}/index.html${route}`, { waitUntil: "load" });
  // The event stream never lets the network go idle, so wait for the connection instead.
  await page
    .getByRole("status")
    .filter({ hasText: /^(Connected|Conectado) ·/ })
    .waitFor();
}

/** The saved searches are a closed section of the side panel until a person opens it. */
export async function openSavedSearches(page: Page): Promise<void> {
  await page.getByRole("complementary", { name: "Library side panel" }).locator("summary", { hasText: "Saved searches" }).click();
}

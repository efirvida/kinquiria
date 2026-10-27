import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HttpClient } from "@gentle-science/discovery";
import type { BrowserSession } from "@gentle-science/harness";
import { createFixtureProject, type FixtureProject } from "./fixture.js";
import type { PackagePort } from "./plugins.js";
import {
  type MethodName,
  type Methods,
  type Task,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "./protocol.js";
import { createWorkbenchServer, type WorkbenchServer } from "./server.js";

/** An in-memory plugin environment: nothing is installed, downloaded or run. Every package adds the "Acme AI" provider. */
export function fakePackages(): PackagePort {
  const installed: { source: string; installedPath: string }[] = [];
  return {
    any: () => installed.length > 0,
    list: async () => installed.map((p) => ({ ...p })),
    addLocal: async (path) => void installed.push({ source: path, installedPath: path }),
    install: async (source) =>
      void installed.push({ source, installedPath: `/fake/${source.replace(/^npm:/, "")}` }),
    remove: async (source) => {
      const at = installed.findIndex((p) => p.source === source);
      if (at >= 0) installed.splice(at, 1);
    },
    search: async () => [{ name: "pi-acme-provider", version: "1.0.0", description: "Acme AI" }],
    load: async () => ({
      entries: [
        {
          id: "acme",
          name: "Acme AI",
          apiKey: true,
          signIn: undefined,
          baseUrl: undefined,
          models: [],
        },
      ],
      errors: [],
    }),
  };
}

export const NOW = new Date("2026-10-25T12:00:00.000Z");

export interface Harness {
  readonly fixture: FixtureProject;
  readonly server: WorkbenchServer;
  readonly events: WorkbenchEvent[];
  /** Call a method; assert the response and every event so far honour the contract. */
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw(method: string, params: unknown): Promise<WorkbenchResponse>;
  /** Resolve when the task `id` reaches a final state; a folder import unless `kind` says otherwise. */
  finished<K extends Task["kind"] = "folder_import">(
    id: string,
    kind?: K,
  ): Promise<Extract<Task, { kind: K }>>;
}

let counter = 0;

export async function withHarness(
  run: (harness: Harness) => Promise<void>,
  options: { defaultLibraryRoot?: string; http?: HttpClient; browser?: BrowserSession } = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-library-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    env: {},
    ...(options.http === undefined ? {} : { http: options.http }),
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    credentialsPath: join(dir, "user-secrets", "credentials.json"),
    now: () => NOW,
    packages: fakePackages(),
    providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
    // No real browser sign-in server is ever started by a test.
    subscriptions: {
      signIn: async (_provider, _path, onUrl) => onUrl("https://auth.example/login"),
      signedIn: async () => true,
      signOut: async () => {},
    },
    ...(options.defaultLibraryRoot === undefined
      ? {}
      : { defaultLibraryRoot: options.defaultLibraryRoot }),
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `r${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const finished = async <K extends Task["kind"] = "folder_import">(id: string, _kind?: K) => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const { tasks } = await call("tasks.list", {});
      const found = tasks.find((task) => task.id === id);
      if (found && !["queued", "running"].includes(found.state))
        return found as Extract<Task, { kind: K }>;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`task ${id} did not finish`);
  };
  try {
    await run({ fixture, server, events, call, raw, finished });
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

export const errorOf = (response: WorkbenchResponse) => {
  assert.equal(response.ok, false, JSON.stringify(response));
  return response.ok ? { code: "", message: "" } : response.error;
};

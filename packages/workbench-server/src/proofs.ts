/**
 * The files of proofs of a project (ADR-0085): one Lean server while they are written, and the check that says what is
 * proved.
 *
 * Lean runs what is written in a file to read it, so nothing is read until the person says yes once in the project. The
 * answer is kept with the application's configuration and not in the project: one that is received cannot bring it.
 *
 * A theorem keeps its mark after a change when the file is the same from its beginning to the end of the theorem, for
 * nothing that comes after can change it.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { leanNameBefore } from "@kinquiria/formats";
import type { ProofPort } from "@kinquiria/harness";
import { onlyOf } from "./environment-of.js";
import { MethodError, refusal, safeMessage, toSay } from "./errors.js";
import { createLanguageSession } from "./language-session.js";
import {
  checkLean,
  type LeanCheck,
  type LeanPlace,
  leanEnvironment,
  type RunLean,
} from "./lean-check.js";
import { type LspClient, LspClosed, LspError } from "./lsp.js";
import { guardMemory, leanMemoryLimit } from "./memory-guard.js";
import { createProofPort } from "./proof-port.js";
import {
  type AcceptedTheorem,
  type Diagnostic,
  type Kept,
  type LeanSymbol,
  lineOf,
  markTheorems,
  type ProofStanding,
  pageOf,
  type Range,
  standingOf,
  theoremsOf,
} from "./proof-text.js";
import type { ProofCheck, ProofMessage } from "./proofs-methods.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";
import { lineStarts, offsetOf, type Position } from "./text-places.js";

const IDLE_MINUTES = 10;
/** Each open file is a process of Lean with Mathlib in it. */
const MAX_OPEN = 2;
const MAX_CHARS = 400_000;
const MAX_ITEMS = 200;
const READ_MS = 180_000;

const COMPLETION_KINDS: Readonly<Record<number, string>> = {
  3: "function",
  5: "property",
  6: "variable",
  7: "class",
  9: "namespace",
  14: "keyword",
  21: "variable",
  23: "function",
};

/** What is written of a name before a place, after its last dot. */
const typedAt = ({ text, line, column }: { text: string; line: number; column: number }) =>
  leanNameBefore((text.split(/\r\n|\r|\n/)[line - 1] ?? "").slice(0, column - 1));
/** Lean offers thousands of names in an order of its own: those that begin as what is written, then those that have it. */
function likely<T extends { readonly label: string }>(items: readonly T[], typed: string): T[] {
  const low = typed.toLowerCase();
  const has = items.filter(({ label }) => label.toLowerCase().includes(low));
  const begins = ({ label }: T) => label.toLowerCase().startsWith(low);
  return [...has.filter(begins), ...has.filter((one) => !begins(one))];
}

export interface ProofsOptions {
  readonly projectDir: string;
  readonly configDir: string;
  readonly workDir: string;
  readonly lean: {
    place(): Promise<LeanPlace | undefined>;
    status(): Promise<{ version?: string }>;
  };
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => Date;
  readonly changed: (path: string, state: "checking" | "ended" | "stopped") => void;
  readonly run?: RunLean;
  readonly idleMs?: number;
  readonly readMs?: number;
  readonly log?: (line: string) => void;
}

type NoAnswer =
  | { readonly state: "not_installed" | "ask" | "superseded" }
  | { readonly state: "unavailable"; readonly reason: string };

export type ProofsService = ReturnType<typeof createProofs>;

export function createProofs(options: ProofsOptions) {
  const { projectDir, lean } = options;
  const readMs = options.readMs ?? READ_MS;
  const permissions = join(options.configDir, "proofs.json");
  const project = resolve(projectDir);

  const allowedIn = (): readonly string[] => {
    const { projects } = readConfiguration(permissions) as { projects?: unknown };
    return Array.isArray(projects) ? projects.filter((one) => typeof one === "string") : [];
  };
  const allowed = (): boolean => {
    try {
      return allowedIn().includes(project);
    } catch {
      return false;
    }
  };
  const allow = (): void => {
    if (!allowed()) writeConfiguration(permissions, { projects: [...allowedIn(), project] });
  };

  /** What Lean needs of the computer, and none of the application's keys. */
  const environment = () =>
    onlyOf(options.env, [
      "PATH",
      "Path",
      "HOME",
      "USERPROFILE",
      "TMPDIR",
      "TEMP",
      "TMP",
      "SystemRoot",
    ]);

  // ---- the server --------------------------------------------------------------------------------------------------------

  interface Reading {
    version: number;
    diagnostics: readonly Diagnostic[];
    /** Lean ended with the text of this version. */
    done: number;
    /** The process of the file ended by itself on the text of this version. */
    ended: number;
    waiting: { version: number; answer(how: "done" | "superseded" | "ended"): void }[];
  }
  const readings = new Map<string, Reading>();
  let asking = 0;
  const readingOf = (uri: string): Reading => {
    const known = readings.get(uri);
    if (known !== undefined) return known;
    const made: Reading = { version: 0, diagnostics: [], done: 0, ended: 0, waiting: [] };
    readings.set(uri, made);
    return made;
  };
  const settle = (reading: Reading) => {
    const still = [];
    for (const one of reading.waiting)
      if (one.version <= reading.ended) one.answer("ended");
      else if (one.version < reading.version) one.answer("superseded");
      else if (one.version <= reading.done) one.answer("done");
      else still.push(one);
    reading.waiting = still;
  };

  const session = createLanguageSession({
    label: "Lean",
    id: "lean",
    languageId: "lean4",
    async launch() {
      const place = await lean.place();
      if (place === undefined) return undefined;
      const bin = join(place.root, "bin");
      const cwd = join(options.workDir, "server");
      mkdirSync(cwd, { recursive: true });
      return {
        command: join(bin, process.platform === "win32" ? "lean.exe" : "lean"),
        args: ["--server", ...leanMemoryLimit()],
        cwd,
        env: leanEnvironment(place, environment()),
      };
    },
    capabilities: {
      textDocument: {
        publishDiagnostics: {},
        completion: {},
        hover: { contentFormat: ["markdown"] },
        documentSymbol: { hierarchicalDocumentSymbolSupport: true },
      },
    },
    onNotification(method, params) {
      const said = params as {
        uri?: string;
        version?: number;
        diagnostics?: Diagnostic[];
        textDocument?: { uri: string; version?: number };
        processing?: { kind?: number }[];
      };
      if (method === "textDocument/publishDiagnostics" && said.uri !== undefined) {
        const reading = readings.get(said.uri);
        if (reading === undefined || (said.version ?? reading.version) !== reading.version) return;
        reading.diagnostics = said.diagnostics ?? [];
      }
      if (method === "$/lean/fileProgress" && said.textDocument !== undefined) {
        const reading = readings.get(said.textDocument.uri);
        if (reading === undefined) return;
        // The process of this file ended by itself (kind 2).
        if (said.processing?.some(({ kind }) => kind === 2)) {
          reading.ended = said.textDocument.version ?? reading.version;
          return settle(reading);
        }
        if (said.processing?.length === 0) {
          reading.done = said.textDocument.version ?? reading.version;
          settle(reading);
        }
      }
    },
    busy: () => asking > 0,
    maxOpen: MAX_OPEN,
    watch: (pid) => guardMemory(pid),
    idleMs: options.idleMs ?? IDLE_MINUTES * 60_000,
    maxRestarts: 3,
    startTimeoutMs: 60_000,
    ...(options.log === undefined ? {} : { log: options.log }),
  });

  /** Puts a text before Lean and asks something of it. */
  async function ask<T>(
    path: string,
    text: string,
    question: (client: LspClient, uri: string, reading: Reading) => Promise<T | NoAnswer>,
  ): Promise<T | NoAnswer> {
    if (session.isClosed()) return { state: "superseded" };
    if (!allowed()) return { state: (await lean.place()) === undefined ? "not_installed" : "ask" };
    if (text.length > MAX_CHARS)
      return {
        state: "unavailable",
        reason: toSay("This file is too long for Lean to read it here."),
      };
    const uri = pathToFileURL(join(project, path)).href;
    asking++;
    session.touch();
    try {
      for (;;) {
        const client = await session.ensure();
        if ("state" in client) return client;
        try {
          const version = session.sync(uri, text);
          const reading = readingOf(uri);
          if (reading.version !== version) {
            reading.version = version;
            reading.diagnostics = [];
            settle(reading);
          }
          const answer = await question(client, uri, reading);
          session.worked();
          return answer;
        } catch (error) {
          // Lean says no to a question about a text that has changed since.
          if (error instanceof LspError) return { state: "superseded" };
          readings.delete(uri);
          const again = await session.failed(error);
          if (again !== true) return again;
        }
      }
    } finally {
      asking--;
      session.touch();
    }
  }

  const whole = (client: LspClient, reading: Reading): Promise<"done" | "superseded" | "ended"> =>
    new Promise((answer, reject) => {
      const timer = setTimeout(() => reject(new Error("Lean did not end in time.")), readMs);
      timer.unref();
      void client.exited.then(() => {
        clearTimeout(timer);
        reject(new LspClosed("Lean ended"));
      });
      reading.waiting.push({
        version: reading.version,
        answer(how) {
          clearTimeout(timer);
          answer(how);
        },
      });
      settle(reading);
    });

  const at = (uri: string, { line, column }: { line: number; column: number }) => ({
    textDocument: { uri },
    position: { line: line - 1, character: column - 1 },
  });

  // ---- the check ---------------------------------------------------------------------------------------------------------

  const fileOf = (path: string) =>
    join(
      layoutPath(projectDir, "proofs"),
      `${createHash("sha256").update(path).digest("hex").slice(0, 24)}.json`,
    );
  function readKeptFile(file: string): Kept | undefined {
    try {
      const kept = JSON.parse(readFileSync(file, "utf8")) as Kept;
      return typeof kept.path === "string" && typeof kept.text === "string" ? kept : undefined;
    } catch {
      return undefined;
    }
  }
  function keptOf(path: string): Kept | undefined {
    const kept = readKeptFile(fileOf(path));
    return kept?.path === path ? kept : undefined;
  }
  /** A saved file of the project; a path that leaves it is not one. */
  const textOf = async (path: string): Promise<string | undefined> => {
    const file = join(project, path);
    if (!file.startsWith(project + sep)) return undefined;
    return readFile(file, "utf8").catch(() => undefined);
  };
  const standing = async (path: string, name: string): Promise<ProofStanding> => {
    const kept = keptOf(path);
    const text = await textOf(path);
    const changed =
      text === undefined ? undefined : await stat(join(project, path)).catch(() => undefined);
    // One that was never checked on this computer says nothing of when it changed.
    const at = kept === undefined ? undefined : (changed?.mtime.toISOString() ?? kept.at);
    const line = text === undefined ? undefined : lineOf(text, name);
    return {
      ...standingOf(kept, name, text),
      ...(at === undefined ? {} : { at }),
      ...(line === undefined ? {} : { line }),
    };
  };
  const saidOf = (kept: Kept, text: string): ProofCheck => ({
    at: kept.at,
    lean: kept.lean,
    state: kept.result.state,
    current: kept.text === text ? "yes" : "no",
    ...("why" in kept.result ? { why: kept.result.why } : {}),
  });

  let running: { readonly path: string; readonly stop: AbortController } | undefined;
  let ending: Promise<unknown> = Promise.resolve();

  const free = (): void => {
    if (running !== undefined)
      throw refusal("busy", "Lean is checking {path}. Wait until it ends.", { path: running.path });
  };
  async function installed(): Promise<{ place: LeanPlace; version: string }> {
    const place = await lean.place();
    const { version } = await lean.status();
    if (place === undefined || version === undefined)
      throw refusal("rejected", "Lean is not installed. Add it in Settings.");
    return { place, version };
  }

  /** Checks one saved file and keeps what was found. One at a time: it takes some 2 GB. */
  async function check(path: string, signal?: AbortSignal): Promise<Kept> {
    free();
    const stop = new AbortController();
    const current = { path, stop };
    running = current;
    const stopped = AbortSignal.any([stop.signal, ...(signal === undefined ? [] : [signal])]);
    try {
      const { place, version } = await installed();
      const text = await readFile(join(project, path), "utf8");
      if (text.length > MAX_CHARS)
        throw refusal("rejected", "This file is too long for Lean to read it here.");
      options.changed(path, "checking");
      try {
        const result: LeanCheck = await checkLean({
          lean: place,
          text,
          workDir: options.workDir,
          env: environment(),
          signal: stopped,
          ...(options.run === undefined ? {} : { run: options.run }),
        }).catch((error: unknown) => {
          if (stopped.aborted) throw error;
          return {
            state: "failed" as const,
            step: "start",
            why: safeMessage(error, "Lean could not be started."),
          };
        });
        const kept: Kept = { path, at: options.now().toISOString(), lean: version, text, result };
        mkdirSync(dirname(fileOf(path)), { recursive: true });
        writeWhole(fileOf(path), jsonText(kept));
        return kept;
      } finally {
        running = undefined;
        options.changed(path, stopped.aborted ? "stopped" : "ended");
      }
    } finally {
      if (running === current) running = undefined;
    }
  }

  return {
    async read(params: { path: string; text: string; restart?: true }) {
      const { path, text } = params;
      if (params.restart === true) {
        session.forgive();
        // The same text is read again only by another process.
        await session.stop();
      }
      return ask(path, text, async (client, uri, reading) => {
        const how = await whole(client, reading);
        if (how === "superseded") return { state: "superseded" as const };
        if (how === "ended")
          return {
            state: "unavailable" as const,
            reason: toSay("Lean ended by itself while it read this file. It may need more memory."),
          };
        const { version } = reading;
        const symbols = await client.request<readonly LeanSymbol[] | null>(
          "textDocument/documentSymbol",
          { textDocument: { uri } },
          { timeoutMs: readMs },
        );
        if (reading.version !== version) return { state: "superseded" as const };
        const starts = lineStarts(text);
        const messages = reading.diagnostics.map(
          ({ range, severity, message }): ProofMessage => ({
            from: offsetOf(text, starts, range.start),
            to: offsetOf(text, starts, range.end),
            line: range.start.line + 1,
            severity: severity === 1 ? "error" : severity === 2 ? "warning" : "information",
            text: message,
          }),
        );
        const kept = keptOf(path);
        return {
          state: "read" as const,
          messages,
          theorems: markTheorems(text, theoremsOf(text, symbols ?? []), messages, kept),
          ...(kept === undefined ? {} : { check: saidOf(kept, text) }),
        };
      });
    },

    goals: (params: { path: string; text: string; line: number; column: number }) =>
      ask(params.path, params.text, async (client, uri) => {
        const said = await client.request<{ goals?: readonly string[] } | null>(
          "$/lean/plainGoal",
          at(uri, params),
          { timeoutMs: readMs },
        );
        return said === null
          ? { state: "outside" as const }
          : { state: "read" as const, goals: said.goals ?? [] };
      }),

    complete: (params: { path: string; text: string; line: number; column: number }) =>
      ask(params.path, params.text, async (client, uri) => {
        const said = await client.request<{
          items?: readonly { label: string; kind?: number; detail?: string }[];
        } | null>("textDocument/completion", at(uri, params), { timeoutMs: readMs });
        return {
          state: "read" as const,
          items: likely(said?.items ?? [], typedAt(params))
            .slice(0, MAX_ITEMS)
            .map(({ label, kind, detail }) => ({
              label,
              kind: COMPLETION_KINDS[kind ?? 0] ?? "text",
              ...(detail === undefined ? {} : { detail }),
            })),
        };
      }),

    hover: (params: { path: string; text: string; line: number; column: number }) =>
      ask(params.path, params.text, async (client, uri) => {
        const said = await client.request<{ contents?: { value?: string } } | null>(
          "textDocument/hover",
          at(uri, params),
          { timeoutMs: readMs },
        );
        return { state: "read" as const, text: said?.contents?.value ?? "" };
      }),

    definition: (params: { path: string; text: string; line: number; column: number }) =>
      ask(params.path, params.text, async (client, uri) => {
        const said = await client.request<
          | readonly {
              uri?: string;
              targetUri?: string;
              range?: Range;
              targetSelectionRange?: Range;
            }[]
          | null
        >("textDocument/definition", at(uri, params), { timeoutMs: readMs });
        const here = said?.find((one) => (one.targetUri ?? one.uri) === uri);
        const start = (here?.targetSelectionRange ?? here?.range)?.start;
        if (start !== undefined)
          return { state: "read" as const, line: start.line + 1, column: start.character + 1 };
        const about = await client.request<{ contents?: { value?: string } } | null>(
          "textDocument/hover",
          at(uri, params),
          { timeoutMs: readMs },
        );
        const page = pageOf(about?.contents?.value ?? "");
        return { state: "read" as const, ...(page === undefined ? {} : { page }) };
      }),

    allow(): Record<string, never> {
      allow();
      return {};
    },
    allowed,

    /** Begins a check: the person pressed the button, which is also their yes to Lean. */
    async start(path: string): Promise<Record<string, never>> {
      free();
      await installed();
      await access(join(project, path)).catch(() => {
        throw refusal("not_found", "The file {path} is not there any more.", { path });
      });
      allow();
      ending = check(path).catch((error: unknown) => {
        if (!(error instanceof MethodError)) options.log?.(`lean: ${String(error)}`);
      });
      return {};
    },
    check,
    /** Lean for the agent; nothing while it is not on this computer. */
    async port(): Promise<ProofPort | undefined> {
      const place = await lean.place();
      return place === undefined
        ? undefined
        : createProofPort({
            projectDir,
            lean: place,
            workDir: options.workDir,
            env: environment(),
            free: async () => {
              if (running !== undefined) await ending;
            },
          });
    },
    /** How a theorem of a file stands, with no process of Lean: from the last check and the file as it is saved. */
    standing,
    /** The theorems Lean accepts as the files are now, with what each takes as true beyond Lean's own axioms. */
    async accepted(): Promise<AcceptedTheorem[]> {
      const folder = layoutPath(projectDir, "proofs");
      const files = await readdir(folder).catch(() => []);
      const found = await Promise.all(
        files.map(async (file) => {
          const kept = readKeptFile(join(folder, file));
          if (kept?.result.state !== "checked") return [];
          const text = await textOf(kept.path);
          // Lean makes theorems of its own for a structure, and no line of the file has them.
          const written = kept.result.theorems.filter(({ end }) => end !== undefined);
          return written.flatMap(({ name, axioms }) => {
            const { state, meaning, states = "", terms = [] } = standingOf(kept, name, text);
            return (state === "proved" || state === "assumes") && meaning !== undefined
              ? [{ path: kept.path, name, states, terms, lean: kept.lean, axioms }]
              : [];
          });
        }),
      );
      return found.flat().sort((a, b) => a.path.localeCompare(b.path));
    },
    stop(path: string): Record<string, never> {
      if (running?.path === path) running.stop.abort();
      return {};
    },
    /** Lean is being taken off this computer. */
    async release(): Promise<void> {
      running?.stop.abort();
      await ending;
      await session.stop();
    },
    status: session.status,
    async close(): Promise<void> {
      running?.stop.abort();
      await ending;
      await session.close();
      for (const reading of readings.values()) {
        reading.ended = reading.version;
        settle(reading);
      }
    },
  };
}

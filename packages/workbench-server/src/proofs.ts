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
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import type { ProofPort } from "@kinquiria/harness";
import { MethodError, refusal, safeMessage, toSay } from "./errors.js";
import { createLanguageSession } from "./language-session.js";
import {
  type CheckedTheorem,
  checkLean,
  type LeanCheck,
  type LeanPlace,
  type RunLean,
} from "./lean-check.js";
import { type LspClient, LspClosed, LspError } from "./lsp.js";
import { guardMemory, leanMemoryLimit } from "./memory-guard.js";
import { createProofPort } from "./proof-port.js";
import type { ProofCheck, ProofMessage, ProofTheorem } from "./proofs-methods.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";
import { lineStarts, offsetOf, type Position } from "./text-places.js";

const IDLE_MINUTES = 10;
/** Each open file is a process of Lean with Mathlib in it. */
const MAX_OPEN = 2;
const MAX_CHARS = 400_000;
const MAX_ITEMS = 200;
const READ_MS = 180_000;

interface Range {
  readonly start: Position;
  readonly end: Position;
}
interface Diagnostic {
  readonly range: Range;
  readonly severity?: number;
  readonly message: string;
}
interface LeanSymbol {
  readonly name: string;
  readonly kind: number;
  readonly range: Range;
  readonly selectionRange: Range;
  readonly children?: readonly LeanSymbol[];
}

/**
 * The page that documents a name of Lean or of Mathlib, from what Lean says of it: its whole name first, and at the end the
 * module that has it. Mathlib comes compiled, with no text of its own to open.
 */
export function pageOf(said: string): string | undefined {
  const name = /^```lean\n([^\s:({[]+?)(?:\.\{[^}]*\})?[\s:]/.exec(said)?.[1];
  const module = /\*import ([\p{L}\p{N}_.]+)\*\s*$/u.exec(said)?.[1];
  if (
    name === undefined ||
    module === undefined ||
    !/^(?:Mathlib|Init|Std|Lean|Batteries)\b/.test(module)
  )
    return undefined;
  const path = module.split(".").map(encodeURIComponent).join("/");
  return `https://leanprover-community.github.io/mathlib4_docs/${path}.html#${encodeURIComponent(name)}`;
}

/** What is kept of a check. The text is kept whole: it is what the marks are about. */
interface Kept {
  readonly path: string;
  readonly at: string;
  readonly lean: string;
  readonly text: string;
  readonly result: LeanCheck;
}

export interface Declared {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly line: number;
}

/** The text with its comments and strings blank, every other character where it was. */
export function withoutComments(text: string): string {
  let out = "";
  let at = 0;
  const blank = (to: number) => {
    out += text.slice(at, to).replace(/[^\n]/g, " ");
    at = to;
  };
  while (at < text.length) {
    const two = text.slice(at, at + 2);
    if (two === "--") {
      const end = text.indexOf("\n", at);
      blank(end === -1 ? text.length : end);
    } else if (two === "/-") {
      // They go one inside another.
      let depth = 1;
      let to = at + 2;
      while (to < text.length && depth > 0) {
        const next = text.slice(to, to + 2);
        if (next === "/-") depth++;
        if (next === "-/") depth--;
        to += next === "/-" || next === "-/" ? 2 : 1;
      }
      blank(to);
    } else if (text[at] === '"') {
      let to = at + 1;
      while (to < text.length && text[to] !== '"') to += text[to] === "\\" ? 2 : 1;
      blank(Math.min(to + 1, text.length));
    } else out += text[at++];
  }
  return out;
}

const LEMMA =
  /^[ \t]*((?:@\[[^\]]*\]\s*|(?:protected|private|noncomputable|nonrec)\s+)*)lemma\s+(\S+)/gm;

/**
 * The theorems a text declares, by the names Lean gives them. Lean's own list leaves out what is written with `lemma`, which
 * is a word of Mathlib: those are found in the text, and go on until the next declaration.
 */
export function theoremsOf(text: string, symbols: readonly LeanSymbol[]): Declared[] {
  const starts = lineStarts(text);
  const code = withoutComments(text);
  const every: number[] = [];
  const spaces: { from: number; to: number; within: string }[] = [
    { from: 0, to: text.length, within: "" },
  ];
  const named = (name: string, within: string) =>
    name.startsWith("_root_.") ? name.slice("_root_.".length) : `${within}${name}`;
  const walk = (list: readonly LeanSymbol[], within: string): Declared[] =>
    list.flatMap((symbol) => {
      const from = offsetOf(text, starts, symbol.range.start);
      const to = offsetOf(text, starts, symbol.range.end);
      // A namespace holds others and names them; a section only holds them.
      if (symbol.kind === 3) {
        const inner = symbol.name.startsWith("<") ? within : `${within}${symbol.name}.`;
        every.push(to);
        spaces.push({ from, to, within: inner });
        return walk(symbol.children ?? [], inner);
      }
      every.push(from);
      const before = code.slice(from, offsetOf(text, starts, symbol.selectionRange.start));
      if (!/\btheorem\s+$/.test(before) || /\bprivate\b/.test(before)) return [];
      return [
        {
          name: named(symbol.name, within),
          from,
          to,
          line: symbol.selectionRange.start.line + 1,
        },
      ];
    });
  const listed = walk(symbols, "");
  const lemmas = [...code.matchAll(LEMMA)].filter(
    ([, before]) => !/\bprivate\b/.test(before ?? ""),
  );
  every.push(...lemmas.map(({ index }) => index), text.length);
  const found = lemmas.map(([whole, , name], n): Declared => {
    const from = lemmas[n]?.index ?? 0;
    // The last that holds it is the innermost.
    const within = spaces.findLast((one) => one.from <= from && from < one.to)?.within ?? "";
    const line = text.slice(0, from + whole.length).split(/\r\n|\r|\n/).length;
    return {
      name: named(name as string, within),
      from,
      to: Math.min(...every.filter((one) => one > from)),
      line,
    };
  });
  return [...listed, ...found].sort((a, b) => a.from - b.from);
}

/** What begins another declaration, so that the one before it has ended. */
const NEXT =
  /^\s*(?:$|(?:theorem|lemma|def|abbrev|example|instance|structure|inductive|class|axiom|opaque|noncomputable|private|protected|namespace|section|end|variable|universe|attribute|macro|syntax|notation|local|scoped|omit|include)\b|@\[|#|(?:open|set_option)\b(?![^\n]*\bin\b))/;

/** Whether a theorem that ended at `end` in the text that was checked is the same, and ends there, in this one. */
function holds(checked: string, end: number, text: string): boolean {
  if (checked.slice(0, end) !== text.slice(0, end)) return false;
  const rest = withoutComments(text.slice(end));
  // Something begins at the edge of the page, or nothing more is written.
  return /^\s*$/.test(rest) || (/^\s*\n\S/.test(rest) && NEXT.test(rest));
}

/** The mark of each theorem: what Lean says of the text now, and what the last check found where it still holds. */
export function markTheorems(
  text: string,
  declared: readonly Declared[],
  messages: readonly ProofMessage[],
  kept: Pick<Kept, "text" | "result"> | undefined,
): ProofTheorem[] {
  const found = new Map<string, CheckedTheorem>(
    kept?.result.state === "checked" ? kept.result.theorems.map((one) => [one.name, one]) : [],
  );
  const starts = kept === undefined ? [] : lineStarts(kept.text);
  const still = ({ end }: CheckedTheorem): boolean =>
    kept !== undefined &&
    end !== undefined &&
    holds(
      kept.text,
      offsetOf(kept.text, starts, { line: end.line - 1, character: end.column }),
      text,
    );
  return declared.map(({ name, from, to, line }) => {
    const inside = messages.filter((one) => one.from >= from && one.from <= to);
    const error = inside.find(({ severity }) => severity === "error");
    if (error !== undefined) return { name, line, state: "error", errorLine: error.line };
    const known = found.get(name);
    if (known !== undefined && still(known))
      return {
        name,
        line,
        state: known.state,
        ...(known.through.length === 0 ? {} : { through: known.through }),
        ...(known.axioms.length === 0 ? {} : { axioms: known.axioms }),
        ...(known.states === undefined ? {} : { states: known.states }),
      };
    if (inside.some(({ text: said }) => said.startsWith("declaration uses `sorry`")))
      return { name, line, state: "gap" };
    return { name, line, state: known === undefined ? "none" : "changed" };
  });
}

/** A theorem as the last check left it, against the file as it is saved now. */
export interface ProofStanding {
  /** `lost`: the file, or the theorem in it, is not there. `refused`: the last check did not accept the file. */
  readonly state: "proved" | "gap" | "rests" | "assumes" | "changed" | "refused" | "lost";
  readonly lean?: string;
  readonly through?: readonly string[];
  readonly meaning?: string;
  readonly states?: string;
  readonly terms?: readonly string[];
  /** Where it is in the file now. */
  readonly line?: number;
  /** When its file last changed, or when it was checked if the file is not there. */
  readonly at?: string;
}

/** How a theorem stands for what took it when it meant `meaning`. */
export const standingNow = ({ state, ...now }: ProofStanding, meaning: string) => ({
  ...now,
  state:
    state === "rests"
      ? ("gap" as const)
      : state === "proved" && now.meaning !== meaning
        ? ("other" as const)
        : state,
});

/** The line that begins a theorem, by the last part of its name: the rest may be of a namespace. */
function lineOf(text: string, name: string): number | undefined {
  const own = name.split(".").at(-1) as string;
  const code = withoutComments(text);
  for (const match of code.matchAll(/\b(?:theorem|lemma)\s+([^\s:({[]+)/g))
    if (match[1] === own || match[1]?.endsWith(`.${own}`))
      return code.slice(0, match.index).split("\n").length;
  return undefined;
}

/** A theorem that Lean accepts; with no `axioms` it is proved. */
export interface AcceptedTheorem {
  readonly path: string;
  readonly name: string;
  readonly states: string;
  readonly terms: readonly string[];
  readonly lean: string;
  readonly axioms: readonly string[];
}

function standingOf(kept: Kept | undefined, name: string, text: string | undefined): ProofStanding {
  if (text === undefined) return { state: "lost" };
  if (kept === undefined) return { state: "changed" };
  if (kept.result.state !== "checked")
    return { state: kept.text === text ? "refused" : "changed", lean: kept.lean };
  const found = kept.result.theorems.find((one) => one.name === name);
  if (found === undefined)
    return { state: kept.text === text ? "lost" : "changed", lean: kept.lean };
  const { state, through, meaning, states, terms } = found;
  const same =
    kept.text === text ||
    (found.end !== undefined &&
      holds(
        kept.text,
        offsetOf(kept.text, lineStarts(kept.text), {
          line: found.end.line - 1,
          character: found.end.column,
        }),
        text,
      ));
  return {
    state: same ? state : "changed",
    lean: kept.lean,
    ...(through.length === 0 ? {} : { through }),
    ...(meaning === undefined ? {} : { meaning }),
    ...(states === undefined ? {} : { states }),
    ...(terms === undefined ? {} : { terms }),
  };
}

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
  /[^\s()[\]{}⟨⟩,:;.|@¬]*$/.exec(
    (text.split(/\r\n|\r|\n/)[line - 1] ?? "").slice(0, column - 1),
  )?.[0] ?? "";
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
  const environment = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const key of [
      "PATH",
      "Path",
      "HOME",
      "USERPROFILE",
      "TMPDIR",
      "TEMP",
      "TMP",
      "SystemRoot",
    ]) {
      const value = options.env[key];
      if (value !== undefined) out[key] = value;
    }
    return out;
  };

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
      const env = environment();
      const cwd = join(options.workDir, "server");
      mkdirSync(cwd, { recursive: true });
      return {
        command: join(bin, process.platform === "win32" ? "lean.exe" : "lean"),
        args: ["--server", ...leanMemoryLimit()],
        cwd,
        env: {
          ...env,
          PATH: [bin, env.PATH ?? env.Path ?? ""].filter(Boolean).join(delimiter),
          LEAN_PATH: place.libraries.join(delimiter),
          LEAN_NUM_THREADS: "2",
        },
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

  /** Checks one saved file and keeps what was found. One at a time: it takes some 2 GB. */
  async function check(path: string, signal?: AbortSignal): Promise<Kept> {
    if (running !== undefined)
      throw refusal("busy", "Lean is checking {path}. Wait until it ends.", { path: running.path });
    const stop = new AbortController();
    const current = { path, stop };
    running = current;
    const stopped = AbortSignal.any([stop.signal, ...(signal === undefined ? [] : [signal])]);
    try {
      const place = await lean.place();
      const { version } = await lean.status();
      if (place === undefined || version === undefined)
        throw refusal("rejected", "Lean is not installed. Add it in Settings.");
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
      if (running !== undefined)
        throw refusal("busy", "Lean is checking {path}. Wait until it ends.", {
          path: running.path,
        });
      if ((await lean.place()) === undefined)
        throw refusal("rejected", "Lean is not installed. Add it in Settings.");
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
    keptOf,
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

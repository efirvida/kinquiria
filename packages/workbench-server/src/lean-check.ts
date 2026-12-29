/**
 * What a Lean file proves (ADR-0085, decision 5), checked by the application and not read from marks in an editor.
 *
 * Four processes, one after another, because two of them take about 2 GB each with Mathlib and both in one took 5 to 10:
 *   1. `lean` compiles the file and says what is wrong in it;
 *   2. `leanchecker` passes the compiled file through Lean's kernel again: a theorem can be put in a file without it, and
 *      then it rests on no axiom at all;
 *   3. the axioms each theorem rests on, read with no code of the file loaded;
 *   4. how each theorem reads. This one loads the notation of the file, which is code, so nothing it says decides a verdict.
 *
 * Compiling a Lean file runs what is written in it, as running a notebook does.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { contentHash } from "@kinquiria/core/content-hash";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";
import { guardMemory, leanMemoryLimit, TOO_MUCH_MEMORY } from "./memory-guard.js";

/** The axioms of Lean itself, which nearly every proof of Mathlib rests on. */
const USUAL_AXIOMS: readonly string[] = ["propext", "Classical.choice", "Quot.sound"];
const GAP = "sorryAx";
/** The name the file is compiled under: never the person's, so it cannot hide a module of Mathlib. */
const MODULE = "KinquiriaChecked";

export interface LeanPlace {
  /** The folder of one version of Lean, with `bin/` and `lib/`. */
  readonly root: string;
  /** The folders of compiled libraries (Mathlib and what it needs). */
  readonly libraries: readonly string[];
}

export interface LeanMessage {
  readonly severity: "error" | "warning" | "information";
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

export type TheoremState =
  /** Accepted by the kernel, on Lean's usual axioms only. */
  | "proved"
  /** A `sorry` in its own proof. */
  | "gap"
  /** It uses theorems of the file that have a gap: `through`. */
  | "rests"
  /** Accepted, on axioms that are not Lean's usual ones: `axioms`. */
  | "assumes";

export interface CheckedTheorem {
  readonly name: string;
  readonly state: TheoremState;
  /** The axioms beyond the usual ones, without the one a `sorry` leaves. */
  readonly axioms: readonly string[];
  readonly through: readonly string[];
  readonly states?: string;
  /**
   * The hash of what it states, with every definition of the file behind it, as Lean holds them and with no notation: two
   * theorems with the same one say the same.
   */
  readonly meaning?: string;
  /** The definitions of the file it is written with, as the file has them. */
  readonly terms?: readonly string[];
  readonly line?: number;
  /** Where it ends: a line from 1 and a UTF-16 column from 0. */
  readonly end?: { readonly line: number; readonly column: number };
}

export type LeanCheck =
  | {
      readonly state: "checked";
      readonly messages: readonly LeanMessage[];
      readonly theorems: readonly CheckedTheorem[];
    }
  /** Lean does not accept the file: nothing in it counts as proved. */
  | { readonly state: "errors"; readonly messages: readonly LeanMessage[] }
  /** It compiles, and the kernel refuses what was compiled. */
  | { readonly state: "refused"; readonly why: string }
  /** No verdict: a step could not finish. */
  | { readonly state: "failed"; readonly step: string; readonly why: string };

export interface Ran {
  readonly code: number | null;
  readonly out: readonly string[];
  readonly err: string;
}
export type RunLean = (
  program: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
    readonly signal?: AbortSignal;
  },
) => Promise<Ran>;

const AUDIT = `import Lean
open Lean Meta

def say (fields : List (String × Json)) : IO Unit := do
  IO.println (Json.mkObj fields).compress

/-- What the proof of a theorem uses of its own file, seen through the pieces Lean cuts it into. -/
partial def uses (env : Environment) (own : Name → Bool) (value : Expr) : StateM NameSet (Array Name × Bool) := do
  let mut named := #[]
  let mut gap := false
  for c in value.getUsedConstants do
    if c == \`\`sorryAx then gap := true
    if !own c || (← get).contains c then continue
    modify (·.insert c)
    let some info := env.find? c | continue
    if info matches .thmInfo _ && !c.isInternalDetail && !isPrivateName c then named := named.push c
    else if let some inner := info.value? (allowOpaque := true) then
      let (more, hole) ← uses env own inner
      named := named ++ more
      gap := gap || hole
  return (named, gap)

/-- What a statement means of its own file: every definition behind it, with the pieces Lean makes of each. -/
partial def behind (env : Environment) (own : Name → Bool) (said : Expr) : StateM NameSet (Array ConstantInfo) := do
  let mut found := #[]
  for c in said.getUsedConstants do
    if !own c || (← get).contains c then continue
    modify (·.insert c)
    let some info := env.find? c | continue
    found := found.push info
    let mut inner := #[info.type]
    if let .inductInfo v := info then
      for ctor in v.ctors do
        if let some made := env.find? ctor then inner := inner.push made.type
    if !(info matches .thmInfo _) then
      if let some value := info.value? (allowOpaque := true) then inner := inner.push value
    for one in inner do found := found ++ (← behind env own one)
  return found

/-- A definition as Lean holds it, with no notation of the file. -/
def whole (env : Environment) (info : ConstantInfo) : String := Id.run do
  let mut said := s!"{info.name} : {info.type}"
  if let .inductInfo v := info then
    for ctor in v.ctors do
      if let some made := env.find? ctor then said := said ++ s!" | {ctor} : {made.type}"
  if !(info matches .thmInfo _) then
    if let some value := info.value? (allowOpaque := true) then said := said ++ s!" := {value}"
  return said

unsafe def main (args : List String) : IO UInt32 := do
  let [root, name, step] := args | return 2
  initSearchPath root
  let module := name.toName
  let reads := step == "statements"
  if reads then enableInitializersExecution
  let env ← importModules #[{ module }] {} (trustLevel := 0) (loadExts := reads)
  let some idx := env.getModuleIdx? module | return 3
  let own := fun c => env.getModuleIdxFor? c == some idx
  let all : CoreM Unit := do
    for n in env.header.moduleData[idx.toNat]!.constNames do
      if reads then
        if let some range := (← findDeclarationRanges? n).map (·.range) then
          say [("term", toJson n.toString), ("line", toJson range.pos.line), ("lastLine", toJson range.endPos.line)]
      let some (.thmInfo t) := env.find? n | continue
      if n.isInternalDetail || isPrivateName n || n.hasMacroScopes then continue
      if reads then
        let states ← MetaM.run' do return toString (← ppExpr t.type)
        let range := (← findDeclarationRanges? n).map (·.range)
        say [("name", toJson n.toString), ("states", toJson states), ("line", toJson (range.map (·.pos.line))),
          ("lastLine", toJson (range.map (·.endPos.line))), ("lastColumn", toJson (range.map (·.endCharUtf16)))]
      else
        let (named, gap) := (uses env own t.value).run' {} |>.run
        let terms := (behind env own t.type).run' {} |>.run
        let meaning := "\n".intercalate (toString t.type :: (terms.map (whole env)).toList)
        say [("name", toJson n.toString), ("axioms", toJson ((← collectAxioms n).map toString)),
          ("meaning", toJson meaning), ("terms", toJson (terms.map (·.name.toString))),
          ("uses", toJson (named.map toString)), ("gap", toJson gap)]
  let _ ← all.toIO { fileName := "", fileMap := default, maxHeartbeats := 0 } { env }
  say [("end", toJson true)]
  return 0
`;

const record = (line: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};
const names = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** What `lean --json` says, one message for each line; anything else it prints is not one. */
export function messagesOf(lines: readonly string[]): LeanMessage[] {
  return lines.flatMap((line) => {
    const said = record(line);
    const at = said?.pos as { line?: unknown; column?: unknown } | undefined;
    if (typeof said?.data !== "string" || typeof at?.line !== "number") return [];
    const { severity } = said;
    return [
      {
        severity: severity === "error" || severity === "warning" ? severity : "information",
        line: at.line,
        column: typeof at.column === "number" ? at.column : 0,
        text: said.data,
      },
    ];
  });
}

/** The verdict on each theorem, from the axioms it rests on and what it uses of its own file. */
export function verdicts(
  lines: readonly string[],
): Omit<CheckedTheorem, "states" | "terms" | "line" | "end">[] {
  const read = lines.flatMap((line) => {
    const said = record(line);
    if (typeof said?.name !== "string") return [];
    return [
      {
        name: said.name,
        axioms: names(said.axioms),
        uses: names(said.uses),
        gap: said.gap === true,
        meaning: said.meaning,
      },
    ];
  });
  const open = new Set(read.filter(({ axioms }) => axioms.includes(GAP)).map(({ name }) => name));
  return read.map(({ name, axioms, uses, gap, meaning }) => {
    const beyond = axioms.filter((axiom) => axiom !== GAP && !USUAL_AXIOMS.includes(axiom));
    const through = uses.filter((used) => open.has(used));
    const state: TheoremState = !open.has(name)
      ? beyond.length > 0
        ? "assumes"
        : "proved"
      : gap || through.length === 0
        ? "gap"
        : "rests";
    return {
      name,
      state,
      axioms: beyond,
      through: state === "rests" ? through : [],
      ...(typeof meaning === "string" ? { meaning: contentHash(meaning) } : {}),
    };
  });
}

/** The definitions each theorem is written with, once each and in the order of the file. */
function termsOf(
  text: string,
  audited: readonly (Record<string, unknown> | undefined)[],
  said: readonly (Record<string, unknown> | undefined)[],
): (name: string) => string[] {
  const lines = text.split(/\r\n|\r|\n/);
  const places = new Map(
    said.flatMap((one) =>
      typeof one?.term === "string" &&
      typeof one.line === "number" &&
      typeof one.lastLine === "number"
        ? [[one.term, [one.line, one.lastLine]] as const]
        : [],
    ),
  );
  const used = new Map(
    audited.flatMap((one) =>
      typeof one?.name === "string" ? [[one.name, names(one.terms)] as const] : [],
    ),
  );
  return (name) => {
    const found = (used.get(name) ?? []).flatMap((term) => {
      const place = places.get(term);
      return place === undefined ? [] : [place];
    });
    // What Lean makes of a definition (its constructors, its fields) is written inside it.
    const outer = found.filter(
      ([from, to], at) =>
        !found.some(
          ([a, b], other) =>
            other !== at && a <= from && to <= b && (b - a > to - from || other < at),
        ),
    );
    return outer
      .sort(([a], [b]) => a - b)
      .map(([from, to]) => lines.slice(from - 1, to).join("\n"));
  };
}

const MAX_LINES = 20_000;
/** Runs one program of Lean, with nothing of it left behind when it is stopped. */
export const runLean: RunLean = (program, args, { cwd, env, signal }) =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(program, [...args], {
      ...OWN_GROUP,
      cwd,
      env: { ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: string[] = [];
    let err = "";
    let over = false;
    const unguard = guardMemory(child.pid, {
      over: () => {
        over = true;
      },
    });
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      if (out.length < MAX_LINES) out.push(line);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err = (err + chunk.toString("utf8")).slice(-8000);
    });
    const stop = () => endTree(child.pid);
    signal?.addEventListener("abort", stop, { once: true });
    child.once("error", (error) => {
      signal?.removeEventListener("abort", stop);
      reject(error);
    });
    child.once("close", (code) => {
      unguard();
      if (over) err = TOO_MUCH_MEMORY;
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted) reject(signal.reason);
      else resolve({ code, out, err });
    });
  });

/** How every program of Lean is run, for the editor and for a check: with its libraries, and `folder` beside them. */
export const leanEnvironment = (
  lean: LeanPlace,
  env: Readonly<Record<string, string>> = {},
  folder?: string,
): Record<string, string> => ({
  ...env,
  PATH: [join(lean.root, "bin"), env.PATH ?? env.Path ?? ""].filter(Boolean).join(delimiter),
  LEAN_PATH: [...lean.libraries, ...(folder === undefined ? [] : [folder])].join(delimiter),
  LEAN_NUM_THREADS: "2",
});

export interface LeanCheckOptions {
  readonly lean: LeanPlace;
  /** The text to check: what the editor holds or what is saved, as the caller decides. */
  readonly text: string;
  /** A folder of the application for what is compiled. Emptied of it at the end. */
  readonly workDir: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly run?: RunLean;
}

/** Lean says what is wrong with a program of its own on the standard output. */
const why = ({ out, err, code }: Ran): string =>
  (err.trim() || out.slice(0, 12).join("\n")).split("\n").slice(0, 12).join("\n") ||
  `It ended with ${code ?? "a signal"}.`;

export async function checkLean(options: LeanCheckOptions): Promise<LeanCheck> {
  const { lean, signal, run = runLean } = options;
  await mkdir(options.workDir, { recursive: true });
  const folder = await mkdtemp(join(options.workDir, "check-"));
  // The programs of Lean look for `lean` in the PATH.
  const program = (name: string) => join(lean.root, "bin", name);
  const env = leanEnvironment(lean, options.env, folder);
  const step = (name: string, args: readonly string[]) =>
    run(program(name), args, { cwd: folder, env, ...(signal === undefined ? {} : { signal }) });
  const audit = (what: "axioms" | "statements") =>
    step("lean", [...leanMemoryLimit(), "--run", "Audit.lean", lean.root, MODULE, what]);
  const whole = ({ code, out }: Ran) => code === 0 && record(out.at(-1) ?? "")?.end === true;
  try {
    await writeFile(join(folder, `${MODULE}.lean`), options.text);
    await writeFile(join(folder, "Audit.lean"), AUDIT);
    const built = await step("lean", [
      ...leanMemoryLimit(),
      "--json",
      "-o",
      `${MODULE}.olean`,
      `${MODULE}.lean`,
    ]);
    const messages = messagesOf(built.out);
    if (messages.some(({ severity }) => severity === "error")) return { state: "errors", messages };
    if (built.code !== 0) return { state: "failed", step: "compile", why: why(built) };

    const kernel = await step("leanchecker", [MODULE]);
    if (kernel.code !== 0)
      return /\(kernel\)|found a problem/.test(kernel.err + kernel.out.join("\n"))
        ? { state: "refused", why: why(kernel) }
        : { state: "failed", step: "kernel", why: why(kernel) };

    const axioms = await audit("axioms");
    if (!whole(axioms)) return { state: "failed", step: "axioms", why: why(axioms) };
    // Without the statements the verdicts stand: they only say how each theorem reads.
    const said = (await audit("statements")).out.map(record);
    const reads = new Map(
      said.flatMap((one) => (typeof one?.name === "string" ? [[one.name, one] as const] : [])),
    );
    const terms = termsOf(options.text, axioms.out.map(record), said);
    const theorems = verdicts(axioms.out)
      .map((theorem): CheckedTheorem => {
        const said = reads.get(theorem.name);
        const used = terms(theorem.name);
        return {
          ...theorem,
          ...(used.length === 0 ? {} : { terms: used }),
          ...(typeof said?.states === "string" ? { states: said.states } : {}),
          ...(typeof said?.line === "number" ? { line: said.line } : {}),
          ...(typeof said?.lastLine === "number" && typeof said.lastColumn === "number"
            ? { end: { line: said.lastLine, column: said.lastColumn } }
            : {}),
        };
      })
      .sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    return { state: "checked", messages, theorems };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

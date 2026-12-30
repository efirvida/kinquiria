import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { IconName } from "../../ui/Icon";
import type { BeforeBuild } from "./LacksNotice";

export type Tool = "latexmk" | "tectonic" | "pdflatex" | "xelatex" | "lualatex";
/** Why a build failed, as the server says it (`manuscript.build`, `failed.cause`). */
export type Cause = "exit" | "timeout" | "cancelled" | "no_output" | "copy_failed" | "not_started";

/** What the server could not resolve (`manuscript.build`): present only when a citation or a reference is among it. */
export interface Unresolved {
  readonly citations: readonly {
    readonly key: string;
    readonly file?: string;
    readonly line?: number;
  }[];
  readonly references: readonly {
    readonly id: string;
    readonly macro: string;
    readonly reason: string;
    readonly file?: string;
    readonly line?: number;
  }[];
  /** The server's own sentences. */
  readonly notes: readonly string[];
}

/** What the last build came to: the server's three answers (`manuscript.build`), or that none has run in this session. */
type Lacks = NonNullable<
  Extract<Methods["manuscript.build"]["result"], { status: "failed" }>["lacks"]
>;

export type Result =
  | { state: "idle" }
  | { state: "unavailable"; reason: string }
  | {
      state: "built";
      /** The PDF, project-relative, beside the .tex. */
      pdf: string;
      tool: Tool;
      durationMs: number;
      log: string;
      logTruncated: boolean;
      unresolved?: Unresolved;
      /** The server's notes when there is nothing unresolved: a build that ran with only news to tell. */
      notes?: readonly string[];
    }
  | {
      state: "failed";
      cause: Cause;
      /** Why, in words: the server's reason, or what a refused request said. */
      message: string;
      exit: number | null;
      /** The error lines of the log, and the log itself; empty when no tool ran. */
      errors: readonly string[];
      log: string;
      logTruncated: boolean;
      /** What the LaTeX of this computer lacks for the document: what stopped the build, and how to get it (ADR-0090). */
      lacks?: Lacks;
      /** Absent when no tool ran. */
      tool?: Tool;
      durationMs?: number;
      unresolved?: Unresolved;
      notes?: readonly string[];
    };

export type Answer = Methods["manuscript.build"]["result"];

/** A build of a manuscript as it is now: the last result, and what is happening since. */
export interface Build {
  readonly result: Result;
  /**
   * `waiting`: the text changed and is built after a pause; `building`: a build runs; `stopped`: a file of the manuscript
   * could not be saved because it changed outside (`blockedBy`), so nothing is built until the person chooses a version.
   */
  readonly phase: "still" | "waiting" | "building" | "stopped";
  readonly blockedBy?: string;
  /** The text changed after the last build began. */
  readonly stale: boolean;
  /** Builds start by themselves. */
  readonly auto: boolean;
  /** Whether the project lets the agent translate (Settings › Writing). */
  readonly translates: boolean;
  /** Whether the list of the editor has pieces of LaTeX ready to fill in (Settings › Writing). */
  readonly pieces: boolean;
  readonly quietSeconds: number;
  /** The computer has something to build with; `undefined` until the server says. */
  readonly available: boolean | undefined;
  /** Tectonic builds and has no package yet: its first build downloads them, which takes minutes. */
  readonly fetches: boolean;
  /** When the PDF on screen was made in this session, and how many times one was. */
  readonly madeAt?: Date;
  readonly made: number;
}

/**
 * What the server could not resolve, when something could be listed (citations or references). With nothing unresolved, a note is
 * still never hidden: it comes as `notes`.
 */
function unresolvedOf(result: {
  unresolvedCitations?: Unresolved["citations"];
  unresolvedReferences?: Unresolved["references"];
  bibliographyNotes?: readonly string[];
}): { unresolved: Unresolved } | { notes: readonly string[] } | Record<string, never> {
  const citations = result.unresolvedCitations ?? [];
  const references = result.unresolvedReferences ?? [];
  const notes = result.bibliographyNotes ?? [];
  if (citations.length + references.length > 0)
    return { unresolved: { citations, references, notes } };
  return notes.length === 0 ? {} : { notes };
}

/** The state a server answer is. */
export function fromResult(result: Answer): Result {
  switch (result.status) {
    case "toolchain_unavailable":
      return { state: "unavailable", reason: result.reason };
    case "built":
      return {
        state: "built",
        pdf: result.pdf,
        tool: result.tool,
        durationMs: result.durationMs,
        log: result.log,
        logTruncated: result.logTruncated,
        ...unresolvedOf(result),
      };
    case "failed":
      return {
        state: "failed",
        cause: result.cause,
        message: result.reason,
        exit: result.exit,
        errors: result.errors,
        log: result.log,
        logTruncated: result.logTruncated,
        ...(result.lacks === undefined ? {} : { lacks: result.lacks }),
        ...(result.tool === undefined ? {} : { tool: result.tool }),
        ...(result.durationMs === undefined ? {} : { durationMs: result.durationMs }),
        ...unresolvedOf(result),
      };
  }
}

const say = (message: MessageDescriptor): string => i18n._(message);
/** Seconds with one decimal ("2.1"). */
const seconds = (ms: number): string =>
  i18n.number(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;
/** The PDF a build of `root` leaves beside it. */
export const pdfOf = (root: string): string => root.replace(/\.tex$/i, ".pdf");
const toolName = (tool: Tool): string => (tool === "tectonic" ? "Tectonic" : tool);
const clock = (at: Date): string =>
  `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;

/** The server's reason as a sentence: a tool's name stays as it is, anything else takes a capital; it ends with a full stop. */
function stated(reason: string): string {
  const sentence = /^(latexmk|tectonic|pdflatex|xelatex|lualatex)\b/.test(reason)
    ? reason
    : reason.charAt(0).toUpperCase() + reason.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

const unresolvedCount = (unresolved: Unresolved | undefined): number =>
  unresolved === undefined ? 0 : unresolved.citations.length + unresolved.references.length;

/** What the pane of the PDF says when there is none to show. */
export interface NoPdf {
  readonly icon: IconName;
  readonly title: string;
  readonly text: string;
  /** What the person can do about it. */
  readonly setUp?: true;
}

/** The one state of the build in the header, and what goes with it in the panel and over the PDF. */
export interface BuildState {
  readonly icon: IconName;
  readonly look: "" | "is-ok" | "is-warn" | "is-bad";
  readonly text: string;
  /** One sentence or two: the title of the button and the head of the panel. */
  readonly said: string;
  /** Over the PDF, when it is not the one of the text as it is. */
  readonly note?: string;
  readonly none?: NoPdf;
}

const NONE = (): string => say(msg`No PDF yet`);

/** "Built 2 minutes ago with latexmk in 2.1 s. 9 pages." */
function builtSaid(
  result: Extract<Result, { state: "built" }>,
  madeAt: Date | undefined,
  pages: number | undefined,
  now: Date,
): string {
  const tool = toolName(result.tool);
  const time = seconds(result.durationMs);
  const minutes =
    madeAt === undefined ? 0 : Math.floor((now.getTime() - madeAt.getTime()) / 60_000);
  const at = clock(madeAt ?? now);
  const built =
    minutes < 1
      ? say(msg`Built just now with ${{ tool }} in ${{ time }} s.`)
      : minutes < 60
        ? say(
            msg`${plural({ minutes }, { one: "Built # minute ago", other: "Built # minutes ago" })} with ${{ tool }} in ${{ time }} s.`,
          )
        : say(msg`Built at ${{ at }} with ${{ tool }} in ${{ time }} s.`);
  return pages === undefined
    ? built
    : `${built} ${say(msg`${plural({ pages }, { one: "# page.", other: "# pages." })}`)}`;
}

function failedState(result: Extract<Result, { state: "failed" }>): BuildState {
  const old = say(msg`The last build failed. This PDF does not show your latest changes.`);
  const icon = "x-circle";
  if (result.cause === "timeout") {
    const limit = Math.round((result.durationMs ?? 0) / 1000);
    return {
      icon,
      look: "is-bad",
      text: say(msg`Build stopped`),
      said: say(
        msg`It was stopped after ${{ limit }} s and made no PDF. Look at the end of the log for a step that repeats.`,
      ),
      note: old,
      none: {
        icon,
        title: NONE(),
        text: say(msg`The build took too long and was stopped before it made a PDF.`),
      },
    };
  }
  const { lacks } = result;
  const stopped =
    lacks === undefined
      ? result.errors.length
      : lacks.files.length + (lacks.program === undefined ? 0 : 1);
  // A build that stops leaves every citation without its number: that is what came of it, and no other problem.
  const problems = stopped > 0 ? stopped : unresolvedCount(result.unresolved);
  const tool = result.tool === undefined ? "" : toolName(result.tool);
  const time = seconds(result.durationMs ?? 0);
  return {
    icon,
    look: "is-bad",
    text:
      problems === 0
        ? say(msg`Build failed`)
        : say(
            msg`${plural({ problems }, { one: "Build failed, # problem", other: "Build failed, # problems" })}`,
          ),
    said:
      (result.cause === "exit" || lacks !== undefined) && tool !== ""
        ? say(msg`${{ tool }} stopped after ${{ time }} s. No new PDF was made.`)
        : stated(result.message),
    note: old,
    none: { icon, title: NONE(), text: say(msg`The build failed before it made a PDF.`) },
  };
}

/** What the header says, the first that is so: no LaTeX, a build that runs, a choice to make, changes not built, the last result. */
export function stateOf(
  build: Build,
  { conflict, pages, now = new Date() }: { conflict?: string; pages?: number; now?: Date } = {},
): BuildState {
  const { result } = build;
  if (build.phase === "building") {
    const first = build.fetches
      ? say(
          msg`The first time, Tectonic downloads the LaTeX packages it needs. It can take a few minutes.`,
        )
      : undefined;
    return {
      icon: "refresh",
      look: "",
      text: say(msg`Building…`),
      said:
        first ??
        say(msg`Your files were saved first. The PDF changes only if the build ends well.`),
      note: first ?? say(msg`A new PDF is being built. This is the last one.`),
      none: { icon: "refresh", title: NONE(), text: first ?? say(msg`Building…`) },
    };
  }
  if (build.available === false || result.state === "unavailable")
    return {
      icon: "alert",
      look: "is-warn",
      text: say(msg`No LaTeX`),
      said: say(msg`Building a PDF needs LaTeX, and none was found on this computer.`),
      none: {
        icon: "alert",
        title: NONE(),
        text: say(msg`A PDF needs LaTeX, and none is set up on this computer.`),
        setUp: true,
      },
    };
  const blocked = conflict ?? (build.phase === "stopped" ? build.blockedBy : undefined);
  if (blocked !== undefined) {
    const file = nameOf(blocked);
    return {
      icon: "alert",
      look: "is-warn",
      text: say(msg`Build paused`),
      said: say(msg`${{ file }} changed outside the application. Choose a version first.`),
      note: say(msg`Nothing is built until you choose a version.`),
      none: {
        icon: "alert",
        title: NONE(),
        text: say(msg`Nothing is built until you choose a version.`),
      },
    };
  }
  const press = {
    icon: "clock",
    title: NONE(),
    text: say(msg`It is made the first time the manuscript is built.`),
  } as const;
  if (build.phase === "waiting") {
    const quiet = build.quietSeconds;
    return {
      icon: "clock",
      look: "",
      text: say(msg`Builds when you pause`),
      said: say(msg`Your last changes are saved and built ${{ quiet }} s after you stop typing.`),
      none: press,
    };
  }
  if (!build.auto && build.stale) {
    const at = build.madeAt === undefined ? undefined : clock(build.madeAt);
    return {
      icon: "clock",
      look: "",
      text: say(msg`PDF out of date`),
      said:
        at === undefined
          ? say(msg`Automatic builds are off.`)
          : say(msg`Automatic builds are off. The PDF shows the text of ${{ at }}.`),
      note: say(msg`This PDF is older than the text.`),
      none: press,
    };
  }
  if (result.state === "failed") return failedState(result);
  if (result.state === "built") {
    const said = builtSaid(result, build.madeAt, pages, now);
    const count = unresolvedCount(result.unresolved);
    return count === 0
      ? { icon: "check-circle", look: "is-ok", text: say(msg`PDF up to date`), said }
      : {
          icon: "alert",
          look: "is-warn",
          text: say(msg`Built, ${{ count }} not found`),
          said,
          note: say(
            msg`${plural({ count }, { one: "# thing was not found. It is marked ?? in this PDF.", other: "# things were not found. Each one is marked ?? in this PDF." })}`,
          ),
        };
  }
  return {
    icon: "clock",
    look: "",
    text: say(msg`Not built yet`),
    said: build.auto
      ? say(msg`It is built when you change the text, or with Build now.`)
      : say(msg`Automatic builds are off.`),
    none: press,
  };
}

/** Text with parts set in code (a name, a command). */
export type Part = string | { readonly code: string };

/** One line of the panel: what is wrong, and the place of the text it is about. */
export interface Problem {
  readonly icon: "x-circle" | "alert" | "info";
  readonly place?: { readonly path: string; readonly line?: number };
  /** The place as it is written: from the folder of the manuscript. */
  readonly where: string;
  readonly parts: readonly Part[];
}

/** The parts of a sentence with one name in it, set in code: the sentence is translated with the name as a mark. */
const around = (sentence: string, code: string): Part[] => {
  const at = sentence.indexOf(code);
  return at < 0
    ? [sentence]
    : ([sentence.slice(0, at), { code }, sentence.slice(at + code.length)] as Part[]).filter(
        (part) => part !== "",
      );
};

/** LaTeX's own words for what is wrong, in the words of the application when it is one of the usual ones. */
function meaning(message: string, line: number | undefined, log: string): Part[] {
  if (/Undefined control sequence/.test(message)) {
    // TeX breaks the line of the source just after what it does not know: "l.24 ...the mean life was \meanlife".
    const seen =
      /l\.\d+ .*(\\[A-Za-z@]+|\\[^A-Za-z\s])\s*$/m.exec(message) ??
      new RegExp(`^l\\.${line} .*?(\\\\[A-Za-z@]+|\\\\[^A-Za-z\\s])\\s*$`, "m").exec(log);
    const command = seen?.[1];
    if (command !== undefined) return around(say(msg`Unknown command ${{ command }}`), command);
  }
  const missing = /File [`'"]([^'`"]+)['`"] not found/.exec(message)?.[1];
  if (missing !== undefined) return around(say(msg`File ${{ missing }} not found`), missing);
  if (/Missing \$ inserted/.test(message))
    return around(say(msg`A ${{ sign: "$" }} is missing`), "$");
  return [message];
}

const KINDS: Record<string, MessageDescriptor> = {
  kqfigure: msg`Figure`,
  kqtable: msg`Table`,
  kqvalue: msg`Value`,
  kqcite: msg`Passage`,
  kqnote: msg`Note`,
  kqcaption: msg`Caption`,
};

/** Why a reference could not be used, after its name: the usual reasons in the words of the page, the others as the server says them. */
function why(reason: string): string {
  if (reason === "changed since kept") return ` ${say(msg`changed since it was kept`)}`;
  const claim = /^not admitted: no admitted entity (.+)$/.exec(reason)?.[1];
  const said =
    reason === "file missing"
      ? say(msg`its file is missing`)
      : reason === "unknown reference"
        ? say(msg`the project has no reference with this name`)
        : claim !== undefined
          ? say(msg`there is no accepted claim ${{ claim }}`)
          : reason;
  return `: ${said}`;
}

/** What the Build tab of the panel lists for a result: errors, what was not found, and the notes. */
export function problemsOf(result: Result, root: string): Problem[] {
  if (result.state !== "built" && result.state !== "failed") return [];
  const folder = root.slice(0, root.lastIndexOf("/") + 1);
  const at = (
    file: string | undefined,
    line: number | undefined,
  ): Pick<Problem, "place" | "where"> => {
    if (file === undefined) return { where: "" };
    // The tool names a file from the manuscript's folder; the server, from the project's.
    const written = file.replace(/^\.\//, "");
    const path = folder !== "" && written.startsWith(folder) ? written : `${folder}${written}`;
    const where = `${path.slice(folder.length)}${line === undefined ? "" : `:${line}`}`;
    return { where, place: { path, ...(line === undefined ? {} : { line }) } };
  };
  const problems: Problem[] = [];
  const lacks = result.state === "failed" ? result.lacks : undefined;
  if (lacks !== undefined) {
    // The other errors of the log only follow from what is missing.
    const place = { icon: "x-circle", ...at(nameOf(root), undefined) } as const;
    for (const file of lacks.files)
      problems.push({
        ...place,
        parts: around(say(msg`The LaTeX of this computer does not have ${{ file }}`), file),
      });
    if (lacks.program !== undefined) {
      const program = lacks.program === "biber" ? "Biber" : "BibTeX";
      problems.push({
        ...place,
        parts: [
          lacks.tectonic === true
            ? say(
                msg`This document makes its bibliography with Biber, which Tectonic does not bring`,
              )
            : say(
                msg`This document makes its bibliography with ${{ program }}, and it is not on this computer`,
              ),
        ],
      });
    }
  } else if (result.state === "failed")
    for (const error of result.errors) {
      const found = /^([^\s:]+):(\d+): ([\s\S]*)$/.exec(error);
      const own = /^! ([\s\S]*?)(?: l\.(\d+)[\s\S]*)?$/.exec(error);
      const line = Number(found?.[2] ?? own?.[2]) || undefined;
      problems.push({
        icon: "x-circle",
        // A `!` line names a line and not its file: the manuscript's own is only a guess, so it is not made.
        ...(found ? at(found[1], line) : { where: "" }),
        parts: meaning(found?.[3] ?? error.replace(/^! /, ""), line, result.log),
      });
    }
  for (const { key, file, line } of result.unresolved?.citations ?? [])
    problems.push({
      icon: "alert",
      ...at(file, line),
      parts: around(say(msg`Citation ${{ key }} is not in the library`), key),
    });
  for (const { id, macro, reason, file, line } of result.unresolved?.references ?? []) {
    const kind = KINDS[macro];
    const code = id === "" || kind === undefined ? `\\${macro}${id === "" ? "" : `{${id}}`}` : id;
    problems.push({
      icon: "alert",
      ...at(file, line),
      parts: [...(code === id && kind ? [`${say(kind)} `] : []), { code }, why(reason)],
    });
  }
  for (const note of result.unresolved?.notes ?? result.notes ?? [])
    problems.push(
      /^A refs\.bib that the application did not generate/.test(note)
        ? {
            icon: "info",
            ...at("refs.bib", undefined),
            parts: around(
              say(
                msg`This file was not made by the application, so it was left as it is and the bibliography was not written. Rename it, or point ${{ command: "\\bibliography" }} at another name.`,
              ),
              "\\bibliography",
            ),
          }
        : /\\bibliography does not name refs/.test(note)
          ? {
              icon: "alert",
              where: "",
              parts: around(
                say(
                  msg`The citations from your library print as a question mark: they are in ${{ file: "refs.bib" }}, and the manuscript does not name it. Add ${{ name: "refs" }} to ${{ command: "\\bibliography" }}.`,
                ),
                "\\bibliography",
              ),
            }
          : { icon: "info", where: "", parts: [note] },
    );
  return problems;
}

/** The lines of the log's end the panel shows at first. */
const LOG_TAIL = 40;
export function logOf(result: Result): { text: string; tail: string; cut: boolean } | undefined {
  if ((result.state !== "built" && result.state !== "failed") || result.log === "")
    return undefined;
  const text = result.log.replace(/\s+$/, "");
  return { text, tail: text.split("\n").slice(-LOG_TAIL).join("\n"), cut: result.logTruncated };
}

/** What would stop a build and is known before one (ADR-0114). After a build that stopped for it, its own result says it. */
export function problemsBefore(result: Result, root: string, before: BeforeBuild): Problem[] {
  if (result.state === "failed" && result.lacks !== undefined) return [];
  const folder = root.slice(0, root.lastIndexOf("/") + 1);
  const at = (path = root, line?: number): Pick<Problem, "icon" | "place" | "where"> => ({
    icon: "x-circle",
    place: { path, ...(line === undefined ? {} : { line }) },
    where: `${path.startsWith(folder) ? path.slice(folder.length) : path}${line === undefined ? "" : `:${line}`}`,
  });
  return [
    ...before.files.map(({ file, path, line }) => ({
      ...at(path, line),
      parts: around(say(msg`The LaTeX of this computer does not have ${{ file }}`), file),
    })),
    ...before.notLoaded.map(({ name, package: needed, path, line }) => ({
      ...at(path, line),
      parts: around(
        say(msg`${{ name }} is of the package ${{ needed }}, which the document does not load`),
        name,
      ),
    })),
  ];
}

/** What to do about what the LaTeX of this computer lacks: a sentence, and the line to copy. */
export function remedyOf(
  result: Result,
  before?: BeforeBuild,
): { readonly text: string; readonly line: string } | undefined {
  const lacks = result.state === "failed" ? result.lacks : undefined;
  if (lacks === undefined && before?.command !== undefined)
    return {
      text: say(
        msg`To install what is missing, run this in a terminal. It is looked for again when you come back. One that cannot be installed may have been withdrawn: its page on ctan.org names what took its place.`,
      ),
      line: before.command,
    };
  if (lacks?.command !== undefined)
    return {
      text: say(msg`To install it, run this in a terminal and build again:`),
      line: lacks.command,
    };
  return lacks?.tectonic === true && lacks.program === "biber"
    ? {
        text: say(msg`Tectonic can build it if biblatex is loaded like this:`),
        line: "\\usepackage[backend=bibtex]{biblatex}",
      }
    : undefined;
}

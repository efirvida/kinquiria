import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, refusalOf } from "../../bridge/refusal";
import type { IconName } from "../../ui/Icon";
import type { StatusItem } from "../types";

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

/** What a build of the open file has come to. `built`, `failed` and `unavailable` are the server's three answers (`manuscript.build`). */
export type Build =
  | { state: "idle" }
  /** `tool` is the one the last answer named: the server chooses it, so a first build does not know it yet. */
  | { state: "building"; tool?: Tool }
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
      /** Absent when no tool ran. */
      tool?: Tool;
      durationMs?: number;
      unresolved?: Unresolved;
      notes?: readonly string[];
    };

type Answer = {
  [M in "manuscript.build"]: import("@kinquiria/workbench-server/protocol").Methods[M]["result"];
}["manuscript.build"];

/**
 * What the server could not resolve, when something could be listed (citations or references: the draft's "Not resolved: N"
 * counts only those). With nothing unresolved, a note is still never hidden: it comes as `notes`, and the build keeps its own
 * state with the "Notes" group added.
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
export function fromResult(result: Answer): Build {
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
        ...(result.tool === undefined ? {} : { tool: result.tool }),
        ...(result.durationMs === undefined ? {} : { durationMs: result.durationMs }),
        ...unresolvedOf(result),
      };
  }
}

/**
 * What the build is, given what the server found on this computer: a file that has not been built, with no LaTeX environment
 * to build it, is `unavailable` (files-manuscript-build.html #unavailable) before anything is pressed. A build that ran, or is
 * running, is what it is; so is a question that has not been answered.
 */
export function withToolchain(
  build: Build,
  toolchain: { readonly route?: unknown } | undefined,
): Build {
  if (toolchain === undefined || toolchain.route !== undefined) return build;
  return build.state === "idle"
    ? { state: "unavailable", reason: "no LaTeX environment was found on this computer" }
    : build;
}

type Host = {
  request(method: "manuscript.build", params: { path: string }): Promise<Answer>;
};

const toolOf = (build: Build): Tool | undefined =>
  build.state === "built" || build.state === "failed" || build.state === "building"
    ? build.tool
    : undefined;

/** How long a refused build waits before it asks again. */
const RETRY_MS = 1000;

/**
 * Asks the server to build the open file with the latexmk or Tectonic it finds on the PATH, and keeps what came of it.
 * `serial` counts the answers, so the PDF pane opens the file again after each. The server builds one manuscript at a time and
 * refuses a second request: that is shown as building (files-manuscript-build.html #building), and asked again until the first
 * build ends.
 */
export function useBuild(
  host: Host,
  path: string,
  retryMs: number = RETRY_MS,
): { build: Build; serial: number; run(): void } {
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const [serial, setSerial] = useState(0);
  const live = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const run = useCallback(() => {
    const ask = () => {
      host.request("manuscript.build", { path }).then(
        (result) => {
          if (!live.current) return;
          setBuild(fromResult(result));
          setSerial((count) => count + 1);
        },
        (error: unknown) => {
          if (!live.current) return;
          if (refusalOf(error).code === "conflict") {
            timer.current = setTimeout(ask, retryMs);
            return;
          }
          setBuild({
            state: "failed",
            cause: "not_started",
            message: messageOf(error),
            exit: null,
            errors: [],
            log: "",
            logTruncated: false,
          });
          setSerial((count) => count + 1);
        },
      );
    };
    setBuild((last) => {
      const tool = toolOf(last);
      return { state: "building", ...(tool === undefined ? {} : { tool }) };
    });
    ask();
  }, [host, path, retryMs]);
  return { build, serial, run };
}

/** Seconds with one decimal, as the mockup writes them ("2.1"). */
const seconds = (ms: number): string => (ms / 1000).toFixed(1);
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;
const pdfOf = (file: string): string => file.replace(/\.tex$/i, ".pdf");
const LOG_LIMIT = "256 KiB"; // BUILD_LOG_BYTES of the server's manuscript service: the log it keeps is the last 256 KiB

export interface ErrorLine {
  /** What the mockup sets in code: `file:line` when the line has one, otherwise the whole line, as the server gave it. */
  readonly code: string;
  readonly text: string;
}

/** Text with parts the mockup sets in code. */
export type Part = string | { readonly code: string };

export interface UnresolvedItem {
  readonly icon: IconName;
  readonly parts: readonly Part[];
}
export interface UnresolvedGroup {
  readonly id: "citations" | "references" | "notes";
  readonly heading: string;
  readonly count: number;
  /** The list is `build-errors is-warn` (the notes are the plain one). */
  readonly warn: boolean;
  readonly items: readonly UnresolvedItem[];
}
/** The "Not resolved: N" block of files-manuscript-build.html #built-unresolved. `notice` is the built card's; a failed build has none. */
export interface UnresolvedView {
  readonly count: number;
  readonly notice?: { readonly title: string; readonly text: string };
  readonly groups: readonly UnresolvedGroup[];
}

export type PanelView =
  /** The card of a build that worked, or of none yet (files-manuscript.html #build). */
  | {
      readonly kind: "summary";
      readonly chip: Chip;
      readonly line: {
        readonly icon?: IconName;
        /** The icon is the mockup's green check. */
        readonly ok?: true;
        readonly text: string;
        /** The part the mockup sets in tabular figures. */
        readonly figure?: string;
      };
      /** The PDF's name, and how many pages it has once the PDF is open. */
      readonly file: string;
      readonly pages?: string;
      /** Set when the build ran and could not resolve everything: the chip, the notice and the block are the draft's #built-unresolved. */
      readonly unresolved?: UnresolvedView;
      /** The "Notes" group alone, for a build that ran with notes and nothing unresolved. */
      readonly notes?: UnresolvedGroup;
    }
  | {
      readonly kind: "building";
      readonly chip: Chip;
      readonly line: string;
      readonly notes: readonly string[];
      readonly busy: string;
      readonly button: { readonly label: string; readonly title: string };
    }
  | {
      readonly kind: "unavailable";
      readonly chip: Chip;
      readonly title: string;
      readonly body: readonly (string | { readonly code: string })[];
      /** The link to the Settings page that sets LaTeX up (files-manuscript-build.html #unavailable has a link and no Build PDF). */
      readonly link: string;
    }
  | {
      readonly kind: "failed";
      readonly chip: Chip;
      readonly title: string;
      readonly sentence: string;
      /** The tool and how long it ran; absent when no tool ran. */
      readonly meta?: { readonly tool: Tool; readonly figure: string };
      readonly errors: readonly ErrorLine[];
      /** The log has no error line the server could find (only said when there is a log). */
      readonly noErrors: boolean;
      readonly log?: { readonly text: string; readonly label: string; readonly cut?: string };
      readonly button: string;
      /** Between the error lines and the log, as the draft's comment says. */
      readonly unresolved?: UnresolvedView;
      readonly notes?: UnresolvedGroup;
    };

interface Chip {
  readonly className: string;
  readonly text: string;
  readonly icon?: IconName;
  readonly iconClass?: string;
}

/** The server's reason as a sentence: a tool's name stays as it is, anything else takes a capital; it ends with a full stop. */
function stated(reason: string): string {
  const sentence = /^(latexmk|tectonic)\b/.test(reason)
    ? reason
    : reason.charAt(0).toUpperCase() + reason.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

/** `file:42: message` is the mockup's `<code>file:42</code> message`; any other line is shown whole, as given. */
function errorLine(line: string): ErrorLine {
  const found = /^(\S+?:\d+): (.*)$/.exec(line);
  return found === null
    ? { code: line, text: "" }
    : { code: found[1] as string, text: found[2] as string };
}

const FAILED_BUTTON = "Build PDF again";

const things = (count: number): string => `${count} ${count === 1 ? "thing" : "things"}`;
const withFullStop = (sentence: string): string =>
  /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
const placeOf = (file: string | undefined, line: number | undefined): readonly Part[] =>
  file === undefined ? [] : [{ code: line === undefined ? file : `${file}:${line}` }, " "];

/** The groups of the "Not resolved" block, each only when it has items (files-manuscript-build.html #built-unresolved). */
function unresolvedView(unresolved: Unresolved, notice: boolean): UnresolvedView {
  const count = unresolved.citations.length + unresolved.references.length;
  const groups: UnresolvedGroup[] = [];
  if (unresolved.citations.length > 0)
    groups.push({
      id: "citations",
      heading: "Citations",
      count: unresolved.citations.length,
      warn: true,
      items: unresolved.citations.map((one) => ({
        icon: "alert",
        parts: [
          ...placeOf(one.file, one.line),
          { code: one.key },
          " matches no source in the library.",
        ],
      })),
    });
  if (unresolved.references.length > 0)
    groups.push({
      id: "references",
      heading: "References",
      count: unresolved.references.length,
      warn: true,
      items: unresolved.references.map((one) => ({
        icon: "alert",
        parts: [
          ...placeOf(one.file, one.line),
          { code: one.id === "" ? `\\${one.macro}` : `\\${one.macro}{${one.id}}` },
          `: ${withFullStop(one.reason)}`,
        ],
      })),
    });
  if (unresolved.notes.length > 0)
    groups.push({
      id: "notes",
      heading: "Notes",
      count: unresolved.notes.length,
      warn: false,
      items: unresolved.notes.map((note) => ({ icon: "info", parts: [note] })),
    });
  return {
    count,
    ...(notice
      ? {
          notice: {
            title: `The build succeeded, but ${things(count)} could not be resolved`,
            text: "Each one is marked in the PDF where it should appear. The list says which and why.",
          },
        }
      : {}),
    groups,
  };
}

const notesGroup = (notes: readonly string[]): UnresolvedGroup => ({
  id: "notes",
  heading: "Notes",
  count: notes.length,
  warn: false,
  items: notes.map((note) => ({ icon: "info", parts: [note] })),
});

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

/** What the Build dock panel (files-manuscript.html #build and files-manuscript-build.html) says for a build. `pages` is the open PDF's page count. */
export function panelOf(build: Build, file: string, pages: number | undefined): PanelView {
  switch (build.state) {
    case "idle":
      return {
        kind: "summary",
        chip: { className: "chip chip-notrun", text: "Not run" },
        line: { text: "No build yet" },
        file: pdfOf(file),
      };
    case "building":
      return {
        kind: "building",
        chip: {
          className: "chip chip-selected",
          text: "Building",
          icon: "refresh",
          iconClass: "spin",
        },
        line: build.tool === undefined ? "Building…" : `Building with ${build.tool}…`,
        notes: ["The PDF is replaced only when the build ends well."],
        busy: `${file} is already being built. Build PDF is available again when this build ends.`,
        button: { label: "Build PDF", title: `${file} is already being built` },
      };
    case "unavailable":
      return {
        kind: "unavailable",
        chip: { className: "chip chip-inconclusive", text: "Unavailable", icon: "alert" },
        title: "No LaTeX environment is set up",
        body: [
          "Building needs a LaTeX environment, and none was found on this computer. Set one up in Settings: you choose which, and nothing is downloaded until you confirm.",
        ],
        link: "Set up LaTeX",
      };
    case "failed": {
      const timeout = build.cause === "timeout";
      const log =
        build.log === ""
          ? undefined
          : {
              text: build.logTruncated ? `[...] (start of the log cut)\n${build.log}` : build.log,
              label: build.logTruncated
                ? `Build log, last ${LOG_LIMIT}. Scrollable.`
                : "Build log. Scrollable.",
              ...(build.logTruncated
                ? {
                    cut: `The start of the log was cut. This shows the last ${LOG_LIMIT.replace(" ", "\u00a0")}.`,
                  }
                : {}),
            };
      return {
        kind: "failed",
        chip: {
          className: "chip chip-refuted",
          text: timeout ? "Timed out" : "Failed",
          icon: "x-circle",
        },
        title: timeout ? "The build took too long" : "The build failed",
        sentence: timeout
          ? `${build.message} and made no PDF. Look at the end of the log for a step that repeats, then build again.`
          : build.cause === "exit"
            ? `${stated(build.message)} No new PDF was made. Fix the errors below, then build again.`
            : stated(build.message),
        ...(build.tool === undefined || build.durationMs === undefined
          ? {}
          : { meta: { tool: build.tool, figure: `${seconds(build.durationMs)}\u00a0s` } }),
        errors: build.errors.map(errorLine),
        noErrors: build.errors.length === 0 && build.log !== "",
        ...(log === undefined ? {} : { log }),
        button: FAILED_BUTTON,
        ...(build.unresolved === undefined
          ? {}
          : { unresolved: unresolvedView(build.unresolved, false) }),
        ...(build.notes === undefined ? {} : { notes: notesGroup(build.notes) }),
      };
    }
    case "built": {
      const unresolved =
        build.unresolved === undefined ? undefined : unresolvedView(build.unresolved, true);
      return {
        kind: "summary",
        chip:
          unresolved === undefined
            ? { className: "chip chip-supported", text: "Succeeded", icon: "check-circle" }
            : {
                className: "chip chip-inconclusive chip-ink",
                text: `Succeeded, ${unresolved.count} not resolved`,
                icon: "alert",
              },
        line: {
          icon: "check-circle",
          ok: true,
          text: `Last build: ${build.tool}, `,
          figure: `${seconds(build.durationMs)}\u00a0s`,
        },
        file: nameOf(build.pdf),
        ...(pages === undefined ? {} : { pages: `${pages} ${pages === 1 ? "page" : "pages"}` }),
        ...(unresolved === undefined ? {} : { unresolved }),
        ...(build.notes === undefined ? {} : { notes: notesGroup(build.notes) }),
      };
    }
  }
}

/** The build's item in the status bar (files-manuscript.html: "build ✓ 2.1 s", titled "Last build: latexmk, 2.1 s"; files-manuscript-build.html for the rest). `iconClass` is what the mockup puts on the item: the icon carries it here. */
export function statusOf(build: Build, file: string): StatusItem & { iconClass?: string } {
  switch (build.state) {
    case "idle":
      return { icon: "hammer", text: "no build yet", title: "No build has run in this session" };
    case "building":
      return {
        icon: "refresh",
        iconClass: "spin",
        text: "building…",
        title:
          build.tool === undefined
            ? `Building ${pdfOf(file)}`
            : `Building ${pdfOf(file)} with ${build.tool}`,
      };
    case "built": {
      // The mockup keeps the unit with the number in the item and writes a plain space in its title.
      const time = seconds(build.durationMs);
      if (build.unresolved !== undefined) {
        const { citations, references } = build.unresolved;
        const count = citations.length + references.length;
        const kinds = [
          ...(citations.length > 0 ? [plural(citations.length, "citation")] : []),
          ...(references.length > 0 ? [plural(references.length, "reference")] : []),
        ];
        return {
          icon: "alert",
          iconClass: "is-note",
          text: `build ✓ ${count} not resolved`,
          title: `Last build: ${build.tool}, ${time} s. ${things(count)} could not be resolved: ${kinds.join(", ")}. Open the Build panel for the list.`,
        };
      }
      return {
        icon: "check-circle",
        iconClass: "is-on",
        text: `build ✓ ${time}\u00a0s`,
        title: `Last build: ${build.tool}, ${time} s`,
      };
    }
    case "failed": {
      const timeout = build.cause === "timeout";
      return {
        icon: "x-circle",
        iconClass: "is-err",
        text: timeout ? "build ✗ timed out" : "build ✗ failed",
        title: `Last build ${timeout ? "timed out" : "failed"}: ${build.message}. Open the Build panel for the log.`,
      };
    }
    case "unavailable":
      return {
        icon: "alert",
        iconClass: "is-warn",
        text: "build unavailable",
        title: "Cannot build: no LaTeX environment is set up. Open Settings to set one up.",
      };
  }
}

/** The Build button of the viewer's head: its title says what it builds with, and it cannot be pressed while the file is being built. */
export function toolbarOf(build: Build, file: string): { title: string; disabled: boolean } {
  if (build.state === "building")
    return { title: `${file} is already being built`, disabled: true };
  if (build.state === "unavailable")
    return {
      title: "Build PDF (needs a LaTeX environment: set one up in Settings)",
      disabled: false,
    };
  const tool = toolOf(build);
  return { title: tool === undefined ? "Build PDF" : `Build PDF (${tool})`, disabled: false };
}

/** A pane with no PDF to show: the mockup's icon, "No PDF yet" and why. */
export interface NoPdf {
  kind: "none";
  icon: IconName;
  title: string;
  text: string;
}
const NO_PDF_STOPPED: NoPdf = {
  kind: "none",
  icon: "x-circle",
  title: "No PDF yet",
  text: "The build was stopped before it made a PDF. The build panel says why.",
};

export type PaneView =
  /** `note` is the PDF pane's sentence for a build that could not resolve everything (files-manuscript-build.html #built-unresolved). */
  | { kind: "pdf"; target: { path: string }; name: string; note?: readonly Part[] }
  /** The PDF beside the .tex from the last good build, marked out of date; `none` is what the pane says when there is not one. */
  | { kind: "previous"; target: { path: string }; name: string; note: string; none: NoPdf | Empty }
  /** A PDF an earlier session left beside the .tex, drawn as the built pane with no build behind it; `none` is what the pane says when there is not one. */
  | { kind: "beside"; target: { path: string }; name: string; none: Empty }
  | NoPdf
  | Empty;
interface Empty {
  kind: "empty";
  text: string;
}

/**
 * What the PDF pane shows for a build: the built PDF (opened by its project path, as the Reader opens a file of the project),
 * the PDF the last good build left beside the `.tex` while a build runs or has failed (the pane finds out whether there is one
 * by opening it), or why there is none. `path` is the `.tex`'s project path.
 */
export function paneOf(build: Build, path: string): PaneView {
  const beside = pdfOf(path);
  switch (build.state) {
    case "idle":
      // No build in this session says nothing of the file beside the .tex: open it if it is there.
      return {
        kind: "beside",
        target: { path: beside },
        name: nameOf(beside),
        none: {
          kind: "empty",
          text: `No PDF yet. Build asks the server to compile ${nameOf(path)}.`,
        },
      };
    case "building":
      return {
        kind: "previous",
        target: { path: beside },
        name: nameOf(beside),
        note: "A new PDF is being built. Until it is ready, this is the PDF from the last successful build.",
        none: { kind: "empty", text: "Building…" },
      };
    case "unavailable":
      return {
        kind: "none",
        icon: "alert",
        title: "No PDF yet",
        text: "A PDF needs a LaTeX environment, and none is set up. The build panel has the action.",
      };
    case "failed":
      return build.cause === "timeout"
        ? NO_PDF_STOPPED
        : {
            kind: "previous",
            target: { path: beside },
            name: nameOf(beside),
            note: "The last build failed. This is the PDF from the last successful build, so it does not show your latest changes.",
            none: NO_PDF_STOPPED,
          };
    case "built": {
      if (build.unresolved === undefined)
        return { kind: "pdf", target: { path: build.pdf }, name: nameOf(build.pdf) };
      const count = build.unresolved.citations.length + build.unresolved.references.length;
      const one = count === 1;
      return {
        kind: "pdf",
        target: { path: build.pdf },
        name: nameOf(build.pdf),
        note: [
          `${things(count)} could not be resolved. Where ${one ? "it" : "they"} should appear, this PDF has a `,
          { code: "?" },
          " for a citation or a boxed ",
          { code: "??" },
          ` for a reference. The build panel lists ${one ? "it" : "them"}.`,
        ],
      };
    }
  }
}

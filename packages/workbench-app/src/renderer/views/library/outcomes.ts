import type {
  FOLDER_IMPORT_STATUSES,
  FolderImportTask,
  Methods,
} from "@kinquiria/workbench-server/protocol";
import type { IconName } from "../../ui/Icon";
import type { Tone } from "../../ui/StatusLabel";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { whenOf } from "./library-import.ts";

export type Outcome = (typeof FOLDER_IMPORT_STATUSES)[number];

/** The words of ADR-0013 decision 19, each with an icon, so colour is never the only channel. */
export const OUTCOMES: Record<Outcome, { words: string; icon: IconName; tone: Tone }> = {
  identified: { words: "Identified", icon: "check-circle", tone: "on" },
  identified_from_header: { words: "From PDF header", icon: "file-text", tone: "on" },
  ambiguous: { words: "Needs a decision", icon: "alert", tone: "warn" },
  unidentified: { words: "Kept as file only", icon: "file", tone: "off" },
  failed: { words: "Failed", icon: "x-circle", tone: "error" },
  skipped_known: { words: "Already in the library", icon: "minus-circle", tone: "off" },
};

export const ORDER: readonly Outcome[] = [
  "identified",
  "identified_from_header",
  "ambiguous",
  "unidentified",
  "failed",
  "skipped_known",
];

/** What the server answered to a decision about a file (`import.folder.identify`). */
export type Decision = Methods["import.folder.identify"]["result"];

/** The workbench itself acts as `app:workbench`; any other actor is named as it is recorded. */
export const whoIs = (actor: string): string => (actor === "app:workbench" ? "you" : actor);

/** A time as the mockups write it, `2026-10-31 11:04` (`whenOf`); a text that is not a time is kept as it is. */
export function when(ts: string): string {
  return Number.isNaN(Date.parse(ts)) ? ts : whenOf(ts);
}

const DOI = /^(doi:|https?:\/\/(dx\.)?doi\.org\/)?10\./i;

/** A typed value is a DOI when it looks like one (kept as typed, so the server can refuse it with its reason), else a title. */
export function identification(value: string): { doi: string } | { title: string } {
  const text = value.trim();
  return DOI.test(text) ? { doi: text } : { title: text };
}

const ALREADY = /^already decided: (.+) typed this on (.+?)\. It cannot be typed again\.$/;

/** The server's refusal of a second typed value, in the mockup's words; any other problem is the server's sentence. */
function explain(problem: string): string {
  const match = ALREADY.exec(problem);
  if (match === null) return problem;
  const [, actor = "", ts = ""] = match;
  return `Already decided: ${whoIs(actor)} typed this on ${when(ts)}. It cannot be typed again.`;
}

/** The refusal the early client guard shows: the same sentence the server gives for a second typed value. */
export const alreadyTyped = (actor: string, ts: string): string =>
  explain(`already decided: ${actor} typed this on ${ts}. It cannot be typed again.`);

/** Why a decision was not recorded, in words; nothing when it was. */
export function declinedBecause(decision: Decision): string | undefined {
  if (decision.accepted) return undefined;
  const words = decision.problems.map(explain);
  return words.length === 0 ? "Not recorded." : words.join(" ");
}

/** The progress a folder import task reports (`task.updated`): files read so far and the file being read. */
export interface ImportProgress {
  readonly done: number;
  readonly total: number;
  readonly current?: { readonly index: number; readonly path: string };
}

/** The line that says how far an import is: the file it is on, or how many were read. */
export function progressLine(
  state: FolderImportTask["state"],
  progress: ImportProgress | undefined,
): string {
  if (state === "queued" || progress === undefined) return "Waiting to start";
  if (state === "running") {
    const index = progress.current?.index ?? progress.done + 1;
    return `File ${index} of ${progress.total}`;
  }
  return `${progress.done} of ${progress.total} files read`;
}

/** The status bar line of an import, from the task row alone: its folder and its progress. */
export function importingLine(
  folder: string,
  state: FolderImportTask["state"],
  progress: ImportProgress | undefined,
): string {
  const name = folder.endsWith("/") ? folder : `${folder}/`;
  const words = progressLine(state, progress).replace(/^File /, "file ");
  return `${state === "done" ? "Imported" : "Importing"} ${name} · ${words}`;
}

/**
 * The gate in front of the agent's notebook edits and runs (ADR-0052).
 *
 * An edit or a run asks a person first, through the same `ui.confirm` the other write tools use, and the
 * message shows what is asked for (ADR-0046). The person may tick "Don't ask again" and choose a scope; that
 * answer is the only way a permission is ever granted. Edits and runs are remembered separately.
 */
import type { JobPermission } from "./computer-tools.js";
import type { ConnectorPermission } from "./connector-tools.js";
import type { CopyPermission, LinePermission } from "./folder-tools.js";
import type { AnalysesPermission } from "./results-check-tools.js";

/** What an answer was about: cells, or scripts (ADR-0073). An answer about one does not cover the other. */
export type NotebookPermissionKind = "run" | "edit" | "run-script" | "edit-script";
export type NotebookPermissionScope = "notebook" | "project" | "everywhere";

export const NOTEBOOK_PERMISSION_SCOPES: readonly NotebookPermissionScope[] = [
  "notebook",
  "project",
  "everywhere",
];

/** The richer answer of a confirmation: a plain boolean still means approved or declined, nothing remembered. */
export interface ConfirmAnswer {
  readonly approved: boolean;
  /** Present only when the person ticked "Don't ask again". */
  readonly remember?: { readonly scope: NotebookPermissionScope };
}

/**
 * What the confirmation shows and offers to remember: the cell's code for a run, or its source before and
 * after for an edit. A channel that can draw the remember controls reads it; a plain one ignores it.
 */
export interface NotebookChangeOffer {
  readonly kind: "run" | "edit";
  /** The notebook's path, or the script's when `script` is there. */
  readonly notebook: string;
  readonly script?: ScriptLines;
  readonly there?: OnComputer;
  /** How the cell is named for a person, for example "cell 4". */
  readonly cell: string;
  readonly before?: string;
  readonly after: string;
  /** Lines of the two texts that are not here because they are too long. */
  readonly leftOut?: number;
  /** The file changed while the person was answering: this is asked again, about the file as it is now. */
  readonly moved?: boolean;
}

/** The folder of another computer that the file is in. */
export interface OnComputer {
  readonly folder: string;
  readonly computer: string;
  /** The whole path of that folder there. */
  readonly path: string;
}

/** What a script's card names: how many lines the file has, and which of them it is about; the whole file without. */
export interface ScriptLines {
  readonly lines: number;
  readonly from?: number;
  readonly to?: number;
  /** The agent suggested it and it is not in the project yet: allowing adds it, and then it runs. */
  readonly fresh?: boolean;
}

/** A confirmation channel that may answer with a boolean (every existing caller) or a `ConfirmAnswer`. */
export interface NotebookConfirmUi {
  readonly hasUI: boolean;
  confirm(
    title: string,
    message: string,
    offer?: NotebookChangeOffer,
  ): Promise<boolean | ConfirmAnswer>;
  /** Asks for a permission that whoever answers can remember for the session. */
  permit?(
    title: string,
    message: string,
    permission:
      | AnalysesPermission
      | ConnectorPermission
      | JobPermission
      | LinePermission
      | CopyPermission,
  ): Promise<boolean>;
}

/** What the person has chosen to stop being asked about. */
export interface NotebookPermissions {
  allows(kind: NotebookPermissionKind, notebook: string): boolean;
  /** Called by the gate only after a person approved with a remember choice. */
  grant(kind: NotebookPermissionKind, scope: NotebookPermissionScope, notebook: string): void;
}

/** Most characters of a text a confirmation carries; beyond it, it says how many lines it leaves out. */
export const CONFIRM_TEXT_CAP = 100_000;

/** The first whole lines of both texts that fit, the same number of each, and how many lines are left out (ADR-0046). */
export function cutToFit(
  before: string | undefined,
  after: string,
  cap = CONFIRM_TEXT_CAP,
): { readonly before?: string; readonly after: string; readonly leftOut: number } {
  const texts = [before ?? "", after].map((text) => text.split("\n"));
  const longest = Math.max(...texts.map((lines) => lines.length));
  let kept = 0;
  const size = [0, 0];
  while (
    kept < longest &&
    texts.every((lines, at) => (size[at] ?? 0) + (lines[kept]?.length ?? 0) + 1 <= cap + 1)
  ) {
    texts.forEach((lines, at) => {
      size[at] = (size[at] ?? 0) + (lines[kept]?.length ?? 0) + 1;
    });
    kept += 1;
  }
  const whole = (at: number) => (texts[at] ?? []).slice(0, kept).join("\n");
  return {
    ...(before === undefined ? {} : { before: whole(0) }),
    after: whole(1),
    leftOut: texts.reduce((sum, lines) => sum + Math.max(0, lines.length - kept), 0),
  };
}

/** A text for the plain words of a confirmation, never cut without saying so. */
export function capped(text: string, cap = CONFIRM_TEXT_CAP): string {
  const { after, leftOut } = cutToFit(undefined, text, cap);
  return leftOut === 0
    ? after
    : `${after}\n[${leftOut} ${leftOut === 1 ? "line is" : "lines are"} left out]`;
}

/**
 * Asks about `state`, and again when what was asked about moved while the person was answering: they never approve a
 * change that is not the one applied (ADR-0046, amendment of 2026-12-10). `again` answers the state as it is now, or
 * nothing when the change no longer fits it: then the agent has to read and propose anew.
 */
export async function askUntilSettled<S>(
  state: S,
  ask: (state: S, moved: boolean) => Promise<boolean>,
  again: (asked: S) => Promise<{ readonly state: S; readonly moved: boolean } | undefined>,
): Promise<
  | { readonly status: "allowed"; readonly state: S }
  | { readonly status: "declined" }
  | { readonly status: "moved" }
> {
  let asked = state;
  for (let moved = false; ; moved = true) {
    if (!(await ask(asked, moved))) return { status: "declined" };
    const now = await again(asked);
    if (now === undefined) return { status: "moved" };
    if (!now.moved) return { status: "allowed", state: now.state };
    asked = now.state;
  }
}

const normalise = (answer: boolean | ConfirmAnswer): ConfirmAnswer =>
  typeof answer === "boolean" ? { approved: answer } : answer;

const titleOf = ({ title, there }: { readonly title: string; readonly there?: OnComputer }) =>
  there === undefined ? title : title.replace(/\?$/, ` on ${there.computer}?`);

/** `true` when the change may proceed. Throws when nobody can be asked and nothing was remembered. */
export async function allowNotebookChange(input: {
  readonly kind: "run" | "edit";
  readonly notebook: string;
  readonly script?: ScriptLines;
  /** What is done on another computer has the whole account there: no answer given before covers it, and none is kept. */
  readonly there?: OnComputer;
  readonly title: string;
  readonly message: string;
  /** The cell, as the confirmation's remember controls need it. */
  readonly cell: { readonly name: string; readonly before?: string; readonly after: string };
  /** The file changed since the same question was asked. */
  readonly moved?: boolean;
  readonly ui: NotebookConfirmUi | undefined;
  readonly permissions: NotebookPermissions | undefined;
}): Promise<boolean> {
  const remembered: NotebookPermissionKind =
    input.script === undefined ? input.kind : `${input.kind}-script`;
  const thing = input.script === undefined ? "a notebook cell" : "a script";
  // Nobody has seen a file that is not in the project: an answer given before does not cover it.
  if (
    input.there === undefined &&
    input.script?.fresh !== true &&
    input.permissions?.allows(remembered, input.notebook) === true
  )
    return true;
  if (input.ui === undefined || !input.ui.hasUI)
    throw new Error(
      `${input.kind === "run" ? "running" : "editing"} ${thing} needs a person to confirm it; this session has no interactive user`,
    );
  const { leftOut, ...texts } = cutToFit(input.cell.before, input.cell.after);
  const answer = normalise(
    await input.ui.confirm(titleOf(input), input.message, {
      kind: input.kind,
      notebook: input.notebook,
      cell: input.cell.name,
      ...(input.script === undefined ? {} : { script: input.script }),
      ...(input.there === undefined ? {} : { there: input.there }),
      ...texts,
      ...(leftOut === 0 ? {} : { leftOut }),
      ...(input.moved === true ? { moved: true } : {}),
    }),
  );
  if (answer.approved !== true) return false;
  const scope = answer.remember?.scope;
  if (
    input.there === undefined &&
    scope !== undefined &&
    NOTEBOOK_PERMISSION_SCOPES.includes(scope)
  )
    input.permissions?.grant(remembered, scope, input.notebook);
  return true;
}

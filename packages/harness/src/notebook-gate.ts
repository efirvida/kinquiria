/**
 * The gate in front of the agent's notebook edits and runs (ADR-0052).
 *
 * An edit or a run asks a person first, through the same `ui.confirm` the other write tools use, and the
 * message shows what is asked for (ADR-0046). The person may tick "Don't ask again" and choose a scope; that
 * answer is the only way a permission is ever granted. Edits and runs are remembered separately.
 */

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
  /** How the cell is named for a person, for example "cell 4". */
  readonly cell: string;
  readonly before?: string;
  readonly after: string;
}

/** What a script's card names: how many lines the file has, and which of them it is about; the whole file without. */
export interface ScriptLines {
  readonly lines: number;
  readonly from?: number;
  readonly to?: number;
}

/** A confirmation channel that may answer with a boolean (every existing caller) or a `ConfirmAnswer`. */
export interface NotebookConfirmUi {
  readonly hasUI: boolean;
  confirm(
    title: string,
    message: string,
    offer?: NotebookChangeOffer,
  ): Promise<boolean | ConfirmAnswer>;
}

/** What the person has chosen to stop being asked about. */
export interface NotebookPermissions {
  allows(kind: NotebookPermissionKind, notebook: string): boolean;
  /** Called by the gate only after a person approved with a remember choice. */
  grant(kind: NotebookPermissionKind, scope: NotebookPermissionScope, notebook: string): void;
}

/** Most characters of a cell's code or text a confirmation shows; beyond it the message says so. */
export const CONFIRM_TEXT_CAP = 4000;

export function capped(text: string, cap = CONFIRM_TEXT_CAP): string {
  if (text.length <= cap) return text;
  return `${text.slice(0, cap)}\n… [truncated: showing the first ${cap} of ${text.length} characters]`;
}

const normalise = (answer: boolean | ConfirmAnswer): ConfirmAnswer =>
  typeof answer === "boolean" ? { approved: answer } : answer;

/** `true` when the change may proceed. Throws when nobody can be asked and nothing was remembered. */
export async function allowNotebookChange(input: {
  readonly kind: "run" | "edit";
  readonly notebook: string;
  readonly script?: ScriptLines;
  readonly title: string;
  readonly message: string;
  /** The cell, as the confirmation's remember controls need it. */
  readonly cell: { readonly name: string; readonly before?: string; readonly after: string };
  readonly ui: NotebookConfirmUi | undefined;
  readonly permissions: NotebookPermissions | undefined;
}): Promise<boolean> {
  const remembered: NotebookPermissionKind =
    input.script === undefined ? input.kind : `${input.kind}-script`;
  const thing = input.script === undefined ? "a notebook cell" : "a script";
  if (input.permissions?.allows(remembered, input.notebook) === true) return true;
  if (input.ui === undefined || !input.ui.hasUI)
    throw new Error(
      `${input.kind === "run" ? "running" : "editing"} ${thing} needs a person to confirm it; this session has no interactive user`,
    );
  const answer = normalise(
    await input.ui.confirm(input.title, input.message, {
      kind: input.kind,
      notebook: input.notebook,
      cell: input.cell.name,
      ...(input.script === undefined ? {} : { script: input.script }),
      ...(input.cell.before === undefined ? {} : { before: capped(input.cell.before) }),
      after: capped(input.cell.after),
    }),
  );
  if (answer.approved !== true) return false;
  const scope = answer.remember?.scope;
  if (scope !== undefined && NOTEBOOK_PERMISSION_SCOPES.includes(scope))
    input.permissions?.grant(remembered, scope, input.notebook);
  return true;
}

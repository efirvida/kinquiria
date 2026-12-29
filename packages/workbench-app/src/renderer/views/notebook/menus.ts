import { t } from "@lingui/core/macro";
import type { MenuAction, MenuRow } from "../../ui/Menu";
import type { Command } from "./keys";
import type { RunHow } from "./python";

/**
 * The menus of a notebook (notebook.html): from the toolbar, from the "…" of the selected cell and with the right button of the mouse.
 * Each row says its key; what it does is the shell's, which the keys call too.
 */
export interface NotebookActions {
  /** A key's command, on the selection. */
  command(name: Command): void;
  /** Writes in the selected cell. */
  edit(): void;
  run(how: RunHow): void;
  /** Every code cell above the selected one; or it and every one below. */
  runAbove(): void;
  runBelow(): void;
  /** This one and the others that can be left out need the project: without one, their rows are not in the menus. */
  asJob?: (() => void) | undefined;
  restartAnd(then: "restart" | "runAll" | "clearOutputs"): void;
  stopKernel(): void;
  cancelRun(): void;
  addPlain(): void;
  addText(): void;
  duplicate(): void;
  split(): void;
  clearAll(): void;
  clearOutput(): void;
  scrollLong(): void;
  showInFiles?: (() => void) | undefined;
  openLab?: (() => void) | undefined;
  keys(): void;
  details(): void;
  /** On an output of the selected cell, by its place; without one, the output a person would mean (`Target.output`). */
  keep?: (() => void) | undefined;
  note?: (() => void) | undefined;
  reference?: (() => void) | undefined;
  copyImage(): void;
  copyData(): void;
  /** Takes the question to the agent's tab. */
  ask?: ((what: "explain" | "fix" | "other") => void) | undefined;
}

/** What is known of the cell and the output a menu is about. */
export interface Target {
  readonly kind: "code" | "markdown" | "raw";
  readonly running: boolean;
  /** Why its code cannot run now, in words. */
  readonly runBlocked: string | undefined;
  /** The same, of running it as a job. */
  readonly jobBlocked: string | undefined;
  readonly hasOutput: boolean;
  readonly hidden: boolean;
  /** It holds a figure or a table that can be kept. */
  readonly canKeep: boolean;
  /** It is a figure or a table: a manuscript can refer to it once it is kept. */
  readonly canRefer: boolean;
  readonly hasImage: boolean;
  readonly hasRecord: boolean;
  readonly failed: boolean;
  readonly beside: boolean;
  /** The caret is in its text, so that it can be split there. */
  readonly writing: boolean;
}

export interface Shown {
  readonly numbers: boolean;
  readonly scrollLong: boolean;
}

/** A row, when there is something that does it. */
const given = (run: (() => void) | undefined, row: Omit<MenuAction, "run">): MenuAction[] =>
  run === undefined ? [] : [{ ...row, run }];

const noOutput = (target: Target) => (target.hasOutput ? undefined : t`This cell has no output`);

export const editItems = (a: NotebookActions): MenuRow[] => [
  { label: t`Cut`, keys: "X", run: () => a.command("cut") },
  { label: t`Copy`, keys: "C", run: () => a.command("copy") },
  { label: t`Paste below`, keys: "V", run: () => a.command("pasteBelow") },
  { label: t`Duplicate`, run: a.duplicate },
  { label: t`Move up`, keys: "Ctrl+Shift+↑", run: () => a.command("moveUp") },
  { label: t`Move down`, keys: "Ctrl+Shift+↓", run: () => a.command("moveDown") },
  { label: t`Undo`, keys: "Z", run: () => a.command("undo") },
  { label: t`Delete`, icon: "trash", keys: "D  D", run: () => a.command("delete") },
];

const viewItems = (a: NotebookActions, target: Target, shown: Shown): MenuRow[] => [
  {
    label: t`Line numbers`,
    checked: shown.numbers,
    keys: "Shift+L",
    run: () => a.command("lineNumbers"),
  },
  {
    label: t`Output of this cell`,
    checked: target.hasOutput && !target.hidden,
    keys: "O",
    run: () => a.command("toggleOutputs"),
    reason: noOutput(target),
  },
  {
    label: t`Scroll long outputs`,
    checked: shown.scrollLong,
    keys: "Shift+O",
    run: a.scrollLong,
  },
  {
    label: t`Text beside its source`,
    checked: target.beside,
    keys: "Shift+R",
    run: () => a.command("sideBySide"),
    reason: target.kind === "markdown" ? undefined : t`This is not a text cell`,
  },
  { label: t`Fold all headings`, keys: "Ctrl+Shift+←", run: () => a.command("collapseAll") },
  { label: t`Unfold all headings`, keys: "Ctrl+Shift+→", run: () => a.command("expandAll") },
];

const keepItems = (a: NotebookActions, target: Target): MenuRow[] =>
  given(a.keep, {
    label: t`Keep`,
    icon: "pin",
    reason: target.canKeep ? undefined : t`There is nothing to keep, or it is kept already`,
  });
const noteItems = (a: NotebookActions): MenuRow[] =>
  given(a.note, { label: t`Make a note…`, icon: "pencil" });
const copyItems = (a: NotebookActions, target: Target): MenuAction[] => [
  {
    label: t`Copy as image`,
    icon: "copy",
    run: a.copyImage,
    reason: target.hasImage ? undefined : t`This output is not an image`,
  },
  { label: t`Copy as data`, run: a.copyData, reason: noOutput(target) },
];

const askItems = ({ ask }: NotebookActions, target: Target): MenuRow[] =>
  ask === undefined
    ? []
    : [
        {
          label: t`Ask the agent`,
          icon: "sparkle",
          agent: true,
          sub: [
            { label: t`Explain this`, run: () => ask("explain") },
            {
              label: t`Fix the error`,
              run: () => ask("fix"),
              reason: target.failed ? undefined : t`This cell did not fail`,
            },
            { label: t`Ask something else…`, run: () => ask("other") },
          ],
        },
      ];

export function runMenu(a: NotebookActions, target: Target, none: string | undefined): MenuRow[] {
  return [
    { label: t`Run this cell`, icon: "play", keys: "Ctrl+Enter", run: () => a.run("stay") },
    {
      label: t`Run cell and go on`,
      icon: "arrow-down",
      keys: "Shift+Enter",
      run: () => a.run("advance"),
    },
    {
      label: t`Run cell and add one below`,
      icon: "plus",
      keys: "Alt+Enter",
      run: () => a.run("insert"),
    },
    "-",
    { label: t`Run all above`, run: a.runAbove, reason: target.runBlocked },
    { label: t`Run this cell and all below`, run: a.runBelow, reason: target.runBlocked },
    "-",
    {
      label: t`Restart and run all…`,
      icon: "refresh",
      run: () => a.restartAnd("runAll"),
      reason: none,
    },
    ...given(a.asJob, {
      label: t`Run this cell as a job…`,
      icon: "clock",
      reason: target.jobBlocked,
    }),
  ];
}

export const addMenu = (a: NotebookActions): MenuRow[] => [
  { label: t`Code below`, keys: "B", run: () => a.command("insertBelow") },
  { label: t`Code above`, keys: "A", run: () => a.command("insertAbove") },
  { label: t`Text below`, keys: "B  M", run: a.addText },
  { label: t`Heading below`, keys: "Shift+B", run: () => a.command("headingBelow") },
  { label: t`Plain text, never run`, keys: "B  R", run: a.addPlain },
];

export const moreMenu = (
  a: NotebookActions,
  target: Target,
  shown: Shown,
  /** Why the notebook cannot be opened in JupyterLab now, in words. */
  noLab: string | undefined,
): MenuRow[] => [
  { label: t`Edit cells`, icon: "pencil", sub: editItems(a) },
  { label: t`Show and hide`, icon: "eye-off", sub: viewItems(a, target, shown) },
  { label: t`Clear all outputs`, icon: "trash", run: a.clearAll },
  "-",
  ...given(a.showInFiles, { label: t`Show in Files`, icon: "folder" }),
  ...given(a.openLab, { label: t`Open in JupyterLab`, icon: "external", reason: noLab }),
  ...(a.showInFiles === undefined && a.openLab === undefined ? [] : ["-" as const]),
  {
    label: t`All commands and keys…`,
    icon: "list-checks",
    keys: "Ctrl+Shift+H",
    run: a.keys,
  },
];

/** The "…" of the selected cell, and the right button on a cell. */
export function cellMenu(a: NotebookActions, target: Target): MenuRow[] {
  const change = (
    label: string,
    kind: Target["kind"],
    keys: string,
    command: Command,
  ): MenuRow => ({
    label,
    radio: true,
    checked: target.kind === kind,
    keys,
    run: () => a.command(command),
  });
  const ofProject = [...noteItems(a), ...askItems(a, target)];
  return [
    target.running
      ? { label: t`Cancel run`, icon: "stop", run: a.cancelRun }
      : { label: t`Run`, icon: "play", keys: "Ctrl+Enter", run: () => a.run("stay") },
    {
      label: t`More ways to run`,
      sub: [
        { label: t`Run all above`, run: a.runAbove, reason: target.runBlocked },
        { label: t`Run this cell and all below`, run: a.runBelow, reason: target.runBlocked },
        ...given(a.asJob, { label: t`Run as a job…`, reason: target.jobBlocked }),
      ],
    },
    "-",
    {
      label: t`Edit`,
      icon: "pencil",
      sub: editItems(a),
    },
    {
      label: t`Change to`,
      icon: "type",
      sub: [
        change(t`Code`, "code", "Y", "toCode"),
        change(t`Text`, "markdown", "M", "toMarkdown"),
        change(t`Plain text, never run`, "raw", "R", "toRaw"),
        { label: t`Heading, level 1 to 6`, keys: "1 … 6", run: () => a.command("heading1") },
      ],
    },
    {
      label: t`Merge and split`,
      sub: [
        {
          label: t`Split at the cursor`,
          keys: "Ctrl+Shift+-",
          run: a.split,
          reason: target.writing ? undefined : t`Put the cursor in the cell first`,
        },
        { label: t`Merge the selected cells`, keys: "Shift+M", run: () => a.command("merge") },
        {
          label: t`Merge with the one above`,
          keys: "Ctrl+Backspace",
          run: () => a.command("mergeAbove"),
        },
        {
          label: t`Merge with the one below`,
          keys: "Ctrl+Shift+M",
          run: () => a.command("mergeBelow"),
        },
      ],
    },
    ...(target.kind === "code" || ofProject.length > 0 ? ["-" as const] : []),
    ...(target.kind === "code"
      ? [
          {
            label: t`Output`,
            icon: "table" as const,
            sub: [
              ...keepItems(a, target),
              ...copyItems(a, target).map(({ icon: _icon, ...row }) => row),
              {
                label: t`Hide or show`,
                keys: "O",
                run: () => a.command("toggleOutputs"),
                reason: noOutput(target),
              },
              { label: t`Clear`, run: a.clearOutput, reason: noOutput(target) },
              {
                label: t`Run details`,
                icon: "info" as const,
                run: a.details,
                reason: target.hasRecord ? undefined : t`This cell has no record of a run`,
              },
            ],
          },
        ]
      : []),
    ...ofProject,
  ];
}

/** The right button on an output. */
export const outputMenu = (a: NotebookActions, target: Target): MenuRow[] => [
  ...keepItems(a, target),
  ...noteItems(a),
  // Not in the mockup, and kept: a reference to the kept file, which a manuscript cites (ADR-0063).
  ...given(a.reference, {
    label: t`Make a reference…`,
    icon: "book-open",
    reason: target.canRefer ? undefined : t`Only a figure or a table can be cited`,
  }),
  ...(a.keep === undefined && a.note === undefined ? [] : ["-" as const]),
  ...copyItems(a, target),
  "-",
  { label: t`Hide`, keys: "O", run: () => a.command("toggleOutputs") },
  { label: t`Clear`, icon: "trash", run: a.clearOutput },
  ...askItems(a, target),
];

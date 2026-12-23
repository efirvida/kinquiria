import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";
import { HREF } from "../../route";
import type { MenuItem } from "../../ui/ContextMenu";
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
  showInFiles(): void;
  keys(): void;
  details(): void;
  /** On an output of the selected cell, by its place; without one, the output a person would mean (`Target.output`). */
  keep(): void;
  note(): void;
  reference(): void;
  copyImage(): void;
  copyData(): void;
  /** Takes the question to the agent's tab. */
  ask(what: "explain" | "fix" | "other"): void;
}

/** What is known of the cell and the output a menu is about. */
export interface Target {
  readonly kind: "code" | "markdown" | "raw";
  readonly running: boolean;
  /** Why its code cannot run now, in words. */
  readonly runBlocked: string | undefined;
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

const blocked = (reason: string | undefined) => (reason === undefined ? {} : { blocked: reason });
const noOutput = (target: Target) =>
  blocked(target.hasOutput ? undefined : t`This cell has no output`);

export const editItems = (a: NotebookActions): MenuItem[] => [
  { label: t`Cut`, kbd: "X", run: () => a.command("cut") },
  { label: t`Copy`, kbd: "C", run: () => a.command("copy") },
  { label: t`Paste below`, kbd: "V", run: () => a.command("pasteBelow") },
  { label: t`Duplicate`, run: a.duplicate },
  { label: t`Move up`, kbd: "Ctrl+Shift+↑", run: () => a.command("moveUp") },
  { label: t`Move down`, kbd: "Ctrl+Shift+↓", run: () => a.command("moveDown") },
  { label: t`Undo`, kbd: "Z", run: () => a.command("undo") },
  { label: t`Delete`, icon: "trash", kbd: "D  D", run: () => a.command("delete") },
];

const viewItems = (a: NotebookActions, target: Target, shown: Shown): MenuItem[] => [
  {
    label: t`Line numbers`,
    mark: "check",
    on: shown.numbers,
    kbd: "Shift+L",
    run: () => a.command("lineNumbers"),
  },
  {
    label: t`Output of this cell`,
    mark: "check",
    on: target.hasOutput && !target.hidden,
    kbd: "O",
    run: () => a.command("toggleOutputs"),
    ...noOutput(target),
  },
  {
    label: t`Scroll long outputs`,
    mark: "check",
    on: shown.scrollLong,
    kbd: "Shift+O",
    run: a.scrollLong,
  },
  {
    label: t`Text beside its source`,
    mark: "check",
    on: target.beside,
    kbd: "Shift+R",
    run: () => a.command("sideBySide"),
    ...blocked(target.kind === "markdown" ? undefined : t`This is not a text cell`),
  },
  { label: t`Fold all headings`, kbd: "Ctrl+Shift+←", run: () => a.command("collapseAll") },
  { label: t`Unfold all headings`, kbd: "Ctrl+Shift+→", run: () => a.command("expandAll") },
];

const keepItems = (a: NotebookActions, target: Target): MenuItem[] => [
  {
    label: t`Keep`,
    icon: "pin",
    run: a.keep,
    ...blocked(target.canKeep ? undefined : t`There is nothing to keep, or it is kept already`),
  },
];
const copyItems = (a: NotebookActions, target: Target): MenuItem[] => [
  {
    label: t`Copy as image`,
    icon: "copy",
    run: a.copyImage,
    ...blocked(target.hasImage ? undefined : t`This output is not an image`),
  },
  { label: t`Copy as data`, run: a.copyData, ...noOutput(target) },
];

export const askItem = (a: NotebookActions, target: Target): MenuItem => ({
  label: t`Ask the agent`,
  icon: "sparkle",
  children: [
    { label: t`Explain this`, run: () => a.ask("explain") },
    {
      label: t`Fix the error`,
      run: () => a.ask("fix"),
      ...blocked(target.failed ? undefined : t`This cell did not fail`),
    },
    { label: t`Ask something else…`, run: () => a.ask("other") },
  ],
});

export function runMenu(a: NotebookActions, target: Target, none: string | undefined): MenuItem[] {
  return [
    { label: t`Run this cell`, icon: "play", kbd: "Ctrl+Enter", run: () => a.run("stay") },
    {
      label: t`Run cell and go on`,
      icon: "arrow-down",
      kbd: "Shift+Enter",
      run: () => a.run("advance"),
    },
    {
      label: t`Run cell and add one below`,
      icon: "plus",
      kbd: "Alt+Enter",
      run: () => a.run("insert"),
    },
    { label: t`Run all above`, before: true, run: a.runAbove, ...blocked(target.runBlocked) },
    { label: t`Run this cell and all below`, run: a.runBelow, ...blocked(target.runBlocked) },
    {
      label: t`Restart and run all…`,
      icon: "refresh",
      before: true,
      run: () => a.restartAnd("runAll"),
      ...blocked(none),
    },
  ];
}

export const addMenu = (a: NotebookActions): MenuItem[] => [
  { label: t`Code below`, kbd: "B", run: () => a.command("insertBelow") },
  { label: t`Code above`, kbd: "A", run: () => a.command("insertAbove") },
  { label: t`Text below`, kbd: "B  M", run: a.addText },
  { label: t`Heading below`, kbd: "Shift+B", run: () => a.command("headingBelow") },
  { label: t`Plain text, never run`, kbd: "B  R", run: a.addPlain },
];

export const moreMenu = (a: NotebookActions, target: Target, shown: Shown): MenuItem[] => [
  { label: t`Edit cells`, icon: "pencil", children: editItems(a) },
  { label: t`Show and hide`, icon: "eye-off", children: viewItems(a, target, shown) },
  { label: t`Clear all outputs`, icon: "trash", run: a.clearAll },
  { label: t`Show in Files`, icon: "folder", before: true, run: a.showInFiles },
  {
    label: t`All commands and keys…`,
    icon: "list-checks",
    kbd: "Ctrl+Shift+H",
    before: true,
    run: a.keys,
  },
];

/** The "…" of the selected cell, and the right button on a cell. */
export function cellMenu(a: NotebookActions, target: Target): MenuItem[] {
  const change = (
    label: string,
    kind: Target["kind"],
    kbd: string,
    command: Command,
  ): MenuItem => ({
    label,
    mark: "radio",
    on: target.kind === kind,
    kbd,
    run: () => a.command(command),
  });
  return [
    target.running
      ? { label: t`Cancel run`, icon: "stop", run: a.cancelRun }
      : { label: t`Run`, icon: "play", kbd: "Ctrl+Enter", run: () => a.run("stay") },
    {
      label: t`More ways to run`,
      children: [
        { label: t`Run all above`, run: a.runAbove, ...blocked(target.runBlocked) },
        { label: t`Run this cell and all below`, run: a.runBelow, ...blocked(target.runBlocked) },
      ],
    },
    {
      label: t`Edit`,
      icon: "pencil",
      before: true,
      children: editItems(a),
    },
    {
      label: t`Change to`,
      icon: "type",
      children: [
        change(t`Code`, "code", "Y", "toCode"),
        change(t`Text`, "markdown", "M", "toMarkdown"),
        change(t`Plain text, never run`, "raw", "R", "toRaw"),
        { label: t`Heading, level 1 to 6`, kbd: "1 … 6", run: () => a.command("heading1") },
      ],
    },
    {
      label: t`Merge and split`,
      children: [
        {
          label: t`Split at the cursor`,
          kbd: "Ctrl+Shift+-",
          run: a.split,
          ...blocked(target.writing ? undefined : t`Put the cursor in the cell first`),
        },
        { label: t`Merge the selected cells`, kbd: "Shift+M", run: () => a.command("merge") },
        {
          label: t`Merge with the one above`,
          kbd: "Ctrl+Backspace",
          run: () => a.command("mergeAbove"),
        },
        {
          label: t`Merge with the one below`,
          kbd: "Ctrl+Shift+M",
          run: () => a.command("mergeBelow"),
        },
      ],
    },
    ...(target.kind === "code"
      ? [
          {
            label: t`Output`,
            icon: "table" as const,
            before: true,
            children: [
              ...keepItems(a, target),
              ...copyItems(a, target).map(({ icon: _icon, ...row }) => row),
              {
                label: t`Hide or show`,
                kbd: "O",
                run: () => a.command("toggleOutputs"),
                ...noOutput(target),
              },
              { label: t`Clear`, run: a.clearOutput, ...noOutput(target) },
              {
                label: t`Run details`,
                icon: "info" as const,
                run: a.details,
                ...blocked(target.hasRecord ? undefined : t`This cell has no record of a run`),
              },
            ],
          },
        ]
      : []),
    { label: t`Make a note…`, icon: "pencil", before: target.kind !== "code", run: a.note },
    askItem(a, target),
  ];
}

/** The right button on an output. */
export const outputMenu = (a: NotebookActions, target: Target): MenuItem[] => [
  ...keepItems(a, target),
  { label: t`Make a note…`, icon: "pencil", run: a.note },
  // Not in the mockup, and kept: a reference to the kept file, which a manuscript cites (ADR-0063).
  {
    label: t`Make a reference…`,
    icon: "book-open",
    run: a.reference,
    ...blocked(target.canRefer ? undefined : t`Only a figure or a table can be cited`),
  },
  ...copyItems(a, target).map((row, at) => (at === 0 ? { ...row, before: true } : row)),
  { label: t`Hide`, kbd: "O", before: true, run: () => a.command("toggleOutputs") },
  { label: t`Clear`, icon: "trash", run: a.clearOutput },
  askItem(a, target),
];

/** The "+" of the side panel. */
export const newMenu = (create: () => void): MenuItem[] => [
  { label: t`New notebook`, icon: "notebook", run: create },
  { label: t`Open from the project…`, icon: "folder-open", before: true, href: HREF.files },
];

/** An environment a notebook can run in. */
export interface Place {
  readonly name: string;
  readonly version: string | undefined;
  readonly current: boolean;
}

/** Where the code runs (notebook.html, the control at the right of the toolbar). `note` says it in words. */
export function whereMenu(
  a: NotebookActions,
  note: ReactNode,
  places: readonly Place[],
  use: (name: string) => void,
  state: { none: string | undefined; stopped: boolean },
): MenuItem[] {
  const restart = blocked(state.none);
  return [
    { label: t`Where this runs`, note: true, body: note },
    {
      label: t`Restart…`,
      icon: "refresh",
      kbd: "0  0",
      before: true,
      run: () => a.restartAnd("restart"),
      ...restart,
    },
    { label: t`Restart and clear outputs…`, run: () => a.restartAnd("clearOutputs"), ...restart },
    {
      label: t`Stop and free the memory…`,
      run: a.stopKernel,
      ...blocked(state.none ?? (state.stopped ? t`The kernel is not running` : undefined)),
    },
    ...(places.length === 0
      ? []
      : [
          {
            label: t`Use another environment`,
            icon: "box" as const,
            before: true,
            children: places.map((place) => ({
              label: place.name,
              mark: "radio" as const,
              on: place.current,
              ...(place.version === undefined ? {} : { hint: `Python ${place.version}` }),
              run: () => use(place.name),
            })),
          },
        ]),
    {
      label: t`Manage environments…`,
      icon: "sliders",
      before: places.length === 0,
      href: HREF.environments,
    },
  ];
}

import { t } from "@lingui/core/macro";
import type { MenuRow } from "../../ui/Menu";

/** The menus of a script (analysis.html): the ways to run it, and the rest. The keys are Spyder's (ADR-0073 decision 3). */
export interface ScriptActions {
  runFile(): void;
  runBlock(goOn: boolean): void;
  runSelection(): void;
  /** Restarts first, and asks when variables would be lost. */
  cleanRun(): void;
  asJob(): void;
  arguments(): void;
  asNotebook(): void;
  showInFiles(): void;
  runs(): void;
}

/** The ways to run a part of it. */
const blockItems = (
  a: Pick<ScriptActions, "runBlock" | "runSelection">,
  blocked: string | undefined,
): MenuRow[] => [
  {
    label: t`Run this block`,
    icon: "square",
    keys: "Ctrl+Enter",
    run: () => a.runBlock(false),
    reason: blocked,
  },
  {
    label: t`Run block and go on`,
    icon: "arrow-down",
    keys: "Shift+Enter",
    run: () => a.runBlock(true),
    reason: blocked,
  },
  {
    label: t`Run selection or line`,
    icon: "type",
    keys: "F9",
    run: a.runSelection,
    reason: blocked,
  },
];

/** In a folder of another computer (analysis.html#far-run): the file as a program of there, and its blocks in the session. */
export const farRunMenu = (
  a: Pick<ScriptActions, "runFile" | "runBlock" | "runSelection"> & { runWith(): void },
  blocked: { readonly file: string | undefined; readonly block: string | undefined },
): MenuRow[] => [
  { label: t`Run`, icon: "play", keys: "F5", run: a.runFile, reason: blocked.file },
  { label: t`Run with…`, icon: "sliders", run: a.runWith, reason: blocked.file },
  "-",
  ...blockItems(a, blocked.block),
];

/** `blocked` is why nothing can run now, in words; `clean`, why the kernel cannot be started again. */
export function runMenu(
  a: ScriptActions,
  blocked: string | undefined,
  clean: string | undefined,
): MenuRow[] {
  return [
    { label: t`Run the file`, icon: "play", keys: "F5", run: a.runFile, reason: blocked },
    ...blockItems(a, blocked),
    "-",
    {
      label: t`Run the file from a clean start…`,
      icon: "refresh",
      run: a.cleanRun,
      reason: blocked ?? clean,
    },
    { label: t`Run as a job…`, icon: "clock", run: a.asJob, reason: blocked },
    "-",
    { label: t`Arguments and folder…`, icon: "sliders", run: a.arguments },
  ];
}

export const moreMenu = (a: ScriptActions): MenuRow[] => [
  { label: t`Copy as a notebook`, icon: "notebook", run: a.asNotebook },
  { label: t`Show in Files`, icon: "folder", run: a.showInFiles },
  { label: t`Runs of this file…`, icon: "history", run: a.runs },
];

/** The rows of "Where this runs" that only a script has: a console of its own, and the ones there are. */
export const consoleItems = (
  consoles: readonly string[],
  current: string | undefined,
  blocked: string | undefined,
  add: () => void,
  use: (console: string) => void,
): MenuRow[] => [
  {
    label: t`New console`,
    icon: "plus",
    run: add,
    reason: blocked,
  },
  ...(consoles.length < 2
    ? []
    : [
        {
          label: t`Use another console`,
          sub: consoles.map((console) => ({
            label: t`Console ${console}`,
            radio: true,
            checked: console === current,
            run: () => use(console),
          })),
        },
      ]),
];

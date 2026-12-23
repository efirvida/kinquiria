import { t } from "@lingui/core/macro";
import type { MenuItem } from "../../ui/ContextMenu";

/** The menus of a script (analysis.html): the ways to run it, and the rest. The keys are Spyder's (ADR-0073 decision 3). */
export interface ScriptActions {
  runFile(): void;
  runBlock(goOn: boolean): void;
  runSelection(): void;
  /** Restarts first, and asks when variables would be lost. */
  cleanRun(): void;
  arguments(): void;
  asNotebook(): void;
  showInFiles(): void;
  runs(): void;
}

/** `blocked` is why nothing can run now, in words; `clean`, why the kernel cannot be started again. */
export function runMenu(
  a: ScriptActions,
  blocked: string | undefined,
  clean: string | undefined,
): MenuItem[] {
  const why = blocked === undefined ? {} : { blocked };
  const whyClean =
    (blocked ?? clean) === undefined ? {} : { blocked: (blocked ?? clean) as string };
  return [
    { label: t`Run the file`, icon: "play", kbd: "F5", run: a.runFile, ...why },
    {
      label: t`Run this block`,
      icon: "square",
      kbd: "Ctrl+Enter",
      run: () => a.runBlock(false),
      ...why,
    },
    {
      label: t`Run block and go on`,
      icon: "arrow-down",
      kbd: "Shift+Enter",
      run: () => a.runBlock(true),
      ...why,
    },
    { label: t`Run selection or line`, icon: "type", kbd: "F9", run: a.runSelection, ...why },
    {
      label: t`Run the file from a clean start…`,
      icon: "refresh",
      before: true,
      run: a.cleanRun,
      ...whyClean,
    },
    { label: t`Arguments and folder…`, icon: "sliders", before: true, run: a.arguments },
  ];
}

export const moreMenu = (a: ScriptActions): MenuItem[] => [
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
): MenuItem[] => [
  {
    label: t`New console`,
    icon: "plus",
    run: add,
    ...(blocked === undefined ? {} : { blocked }),
  },
  ...(consoles.length < 2
    ? []
    : [
        {
          label: t`Use another console`,
          children: consoles.map((console) => ({
            label: t`Console ${console}`,
            mark: "radio" as const,
            on: console === current,
            run: () => use(console),
          })),
        },
      ]),
];

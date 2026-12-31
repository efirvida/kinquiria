import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import type { KernelInfo } from "../../outputs/types";
import { HREF } from "../../route";
import type { MenuRow } from "../../ui/Menu";
import { clock } from "../../ui/when";
import { runtime, shortVersion } from "../notebook/language";
import { idleTime } from "../notebook/words";

/** The menus that a script and a notebook share (analysis.html, notebook.html): New, and where the code runs. */
export const newMenu = (make: { script(): void; notebook(): void }): MenuRow[] => [
  { label: t`New script`, icon: "file-code", keys: "Ctrl+Alt+N", run: make.script },
  { label: t`New notebook`, icon: "notebook", run: make.notebook },
  "-",
  { label: t`Open from the project…`, icon: "folder-open", href: HREF.files },
];

/** The menu of a script or a notebook of the side panel: what else a file can do is in Files. */
export const documentMenu = (act: {
  readonly busy: boolean;
  rename(): void;
  show(): void;
}): MenuRow[] => [
  {
    label: t`Rename…`,
    keys: "F2",
    ...(act.busy ? { reason: t`Wait until its code ends, or stop it.` } : { run: act.rename }),
  },
  { label: t`Show in Files`, run: act.show },
];

/** An environment the code can run in. */
export interface Place {
  readonly name: string;
  /** What it runs: `Python 3.12`. */
  readonly runtime: string;
  readonly current: boolean;
}

/** The first lines of the menu: where the code runs, in words. `none` is why there is no kernel. */
export function whereNote(
  kernel: KernelInfo | undefined,
  none: string | undefined,
  script = false,
): ReactNode {
  if (none !== undefined) return `${none}.`.replace(/\.\.$/, ".");
  const name = kernel?.environment;
  const version = kernel?.version ?? kernel?.python;
  const language = runtime(
    kernel?.language,
    version === undefined ? undefined : shortVersion(version),
  );
  const since =
    kernel?.running === true && kernel.startedAt !== undefined
      ? clock(new Date(kernel.startedAt))
      : undefined;
  const idle = idleTime(kernel?.idleSeconds ?? kernel?.stoppedAfterSeconds ?? 1800);
  if (script)
    return name === undefined ? (
      <Trans>{language}. The code runs with your own permissions.</Trans>
    ) : (
      <Trans>
        {language} in the environment <b>{name}</b>. The code runs with your own permissions.
      </Trans>
    );
  return name === undefined ? (
    <Trans>
      {language}. The code runs with your own permissions, and stops by itself after {idle} without
      use.
    </Trans>
  ) : since === undefined ? (
    <Trans>
      {language} in the environment <b>{name}</b>. The code runs with your own permissions, and
      stops by itself after {idle} without use.
    </Trans>
  ) : (
    <Trans>
      {language} in the environment <b>{name}</b>, since {since}. The code runs with your own
      permissions, and stops by itself after {idle} without use.
    </Trans>
  );
}

/** The same menu for a kernel on another computer (notebook.html#far-where). `onAsks`: it has queues, and what is asked can change. */
export function farWhereMenu({
  kernel,
  own,
  blocked,
  onRestart,
  onStop,
  onAsks,
  key,
}: {
  kernel: KernelInfo;
  own: readonly MenuRow[];
  blocked: string | undefined;
  onRestart(): void;
  onStop(): void;
  onAsks: (() => void) | undefined;
  /** The keys that restart it, where there are some. */
  key?: string;
}): MenuRow[] {
  const { computer, startedAt, python } = kernel;
  const language = runtime(
    kernel.language ?? "python",
    python === undefined ? undefined : shortVersion(python),
  );
  const idle = idleTime(kernel.idleSeconds ?? kernel.stoppedAfterSeconds ?? 1800);
  const since = startedAt === undefined ? undefined : clock(new Date(startedAt));
  const idles = kernel.running !== true && kernel.waitsFor === undefined;
  return [
    {
      note:
        since === undefined ? (
          <Trans>
            {language} on <b>{computer}</b>. The code runs there with your own permissions, and
            stops by itself after {idle} without use.
          </Trans>
        ) : (
          <Trans>
            {language} on <b>{computer}</b>, since {since}. The code runs there with your own
            permissions, and stops by itself after {idle} without use.
          </Trans>
        ),
    },
    "-",
    {
      label: t`Restart…`,
      icon: "refresh",
      ...(key === undefined ? {} : { keys: key }),
      run: onRestart,
      reason: blocked,
    },
    ...own,
    {
      label: t`Stop and give its place back…`,
      run: onStop,
      reason: blocked ?? (idles ? t`The kernel is not running` : undefined),
    },
    "-",
    ...(onAsks === undefined
      ? []
      : [{ label: t`What it asks for…`, icon: "sliders" as const, run: onAsks }]),
    { label: t`Other computers…`, icon: "monitor", href: HREF.computers },
  ];
}

/** Where the code runs (the control at the right of the toolbar); `own` are the rows of a notebook or of a script alone. */
export function whereMenu({
  note,
  key,
  own,
  places,
  blocked,
  stopped,
  onRestart,
  onStop,
  onUse,
}: {
  note: ReactNode;
  /** The key that restarts, where there is one. */
  key?: string;
  own: readonly MenuRow[];
  places: readonly Place[];
  /** Why the kernel cannot be restarted now, in words. */
  blocked: string | undefined;
  /** It has no process to stop. */
  stopped: boolean;
  onRestart(): void;
  onStop(): void;
  onUse(name: string): void;
}): MenuRow[] {
  return [
    { note },
    "-",
    {
      label: t`Restart…`,
      icon: "refresh",
      ...(key === undefined ? {} : { keys: key }),
      run: onRestart,
      reason: blocked,
    },
    ...own,
    {
      label: t`Stop and free the memory…`,
      run: onStop,
      reason: blocked ?? (stopped ? t`The kernel is not running` : undefined),
    },
    ...(places.length === 0
      ? []
      : [
          "-" as const,
          {
            label: t`Use another environment`,
            icon: "box" as const,
            sub: places.map((place) => ({
              label: place.name,
              radio: true,
              checked: place.current,
              hint: place.runtime,
              run: () => onUse(place.name),
            })),
          },
        ]),
    ...(places.length === 0 ? ["-" as const] : []),
    {
      label: t`Manage environments…`,
      icon: "sliders",
      href: HREF.environments,
    },
    { label: t`Other computers…`, icon: "monitor", href: HREF.computers },
  ];
}

import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { HREF } from "../../route";
import type { MenuItem } from "../../ui/ContextMenu";
import type { KernelInfo } from "../notebook/types";
import { clock } from "../notebook/when";
import { idleTime, shortVersion } from "../notebook/words";

/** The menus that a script and a notebook share (analysis.html, notebook.html): New, and where the code runs. */
export const newMenu = (make: { script(): void; notebook(): void }): MenuItem[] => [
  { label: t`New script`, icon: "file-code", kbd: "Ctrl+Alt+N", run: make.script },
  { label: t`New notebook`, icon: "notebook", run: make.notebook },
  { label: t`Open from the project…`, icon: "folder-open", before: true, href: HREF.files },
];

/** An environment the code can run in. */
export interface Place {
  readonly name: string;
  readonly version: string | undefined;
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
  const language =
    kernel?.python === undefined ? "Python" : `Python ${shortVersion(kernel.python)}`;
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
  own: readonly MenuItem[];
  places: readonly Place[];
  /** Why the kernel cannot be restarted now, in words. */
  blocked: string | undefined;
  /** It has no process to stop. */
  stopped: boolean;
  onRestart(): void;
  onStop(): void;
  onUse(name: string): void;
}): MenuItem[] {
  const reason = (words: string | undefined) => (words === undefined ? {} : { blocked: words });
  return [
    { label: t`Where this runs`, note: true, body: note },
    {
      label: t`Restart…`,
      icon: "refresh",
      ...(key === undefined ? {} : { kbd: key }),
      before: true,
      run: onRestart,
      ...reason(blocked),
    },
    ...own,
    {
      label: t`Stop and free the memory…`,
      run: onStop,
      ...reason(blocked ?? (stopped ? t`The kernel is not running` : undefined)),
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
              run: () => onUse(place.name),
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

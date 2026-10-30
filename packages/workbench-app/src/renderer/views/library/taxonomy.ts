import type { Methods } from "@kinquiria/workbench-server/protocol";

export type TaxonomyView = Methods["taxonomy.get"]["result"];
export type ThemeView = TaxonomyView["themes"][number];
export type Reassessment = TaxonomyView["summary"]["reassessment"];
export type Mode = "all" | "confirmed";

export interface TreeRow {
  readonly theme: ThemeView;
  readonly depth: number;
  /** Has children: drawn as a folder with a twisty. */
  readonly parent: boolean;
}

/** The themes of the person depth first, a parent before its children; the reserved routes are kept apart. */
export function treeRows(themes: readonly ThemeView[]): { rows: TreeRow[]; reserved: ThemeView[] } {
  const own = themes.filter((theme) => !theme.reserved);
  const rows: TreeRow[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const theme of own.filter((t) => t.parentId === parentId)) {
      rows.push({ theme, depth, parent: own.some((t) => t.parentId === theme.id) });
      walk(theme.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return { rows, reserved: themes.filter((theme) => theme.reserved) };
}

/** From the top parent down to the theme. */
export function pathOf(themes: readonly ThemeView[], id: string): ThemeView[] {
  const path: ThemeView[] = [];
  for (let at = themes.find((t) => t.id === id); at !== undefined && path.length < 10; ) {
    path.unshift(at);
    const parentId = at.parentId;
    at = parentId === undefined ? undefined : themes.find((t) => t.id === parentId);
  }
  return path;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const versionsPhrase = (reassessment: Reassessment) => {
  const names = reassessment.byVersion.map((entry) => `v${entry.version}`);
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

/** The banner sentence; nothing when no assignment waits for reassessment. */
export function bannerText(reassessment: Reassessment): string | undefined {
  if (reassessment.total === 0) return undefined;
  const n = reassessment.total;
  return `${plural(n, "assignment was", "assignments were")} made under ${versionsPhrase(reassessment)} and ${n === 1 ? "needs" : "need"} reassessment.`;
}

export const reassessmentTitle = (n: number, reassessment: Reassessment) =>
  `${plural(n, "assignment was", "assignments were")} made under ${versionsPhrase(reassessment)} and ${n === 1 ? "needs" : "need"} reassessment`;

export const modeText = (mode: Mode) =>
  mode === "confirmed"
    ? "Mode: confirmed only. Only assignments a person confirmed are counted; model proposals are left out."
    : "Mode: all. Person-confirmed and model-proposed assignments are both shown, in separate columns.";

/** Every denominator, and the reason theme rows add up to more than the sources. */
export function notesLines(summary: TaxonomyView["summary"]): [string, string, string] {
  return [
    // "2+": the count does not say how many themes each of them sits under.
    `${summary.sources} sources · ${summary.confirmedInTheme} confirmed in at least one theme · ${summary.confirmedInMoreThanOneTheme} in 2+ themes`,
    `Also ${summary.confirmedToReserved} confirmed to a reserved route · ${summary.proposedOnly} proposed, not yet confirmed · ${summary.unstableOnly} unstable · ${summary.notClassified} not classified · ${summary.notRun} not run.`,
    `A source can sit under more than one theme, so theme rows add up to more than the sources: ${summary.confirmedAssignments} confirmed assignments for ${summary.confirmedInTheme} sources.`,
  ];
}

/** The recorded approver without its kind prefix. */
export const nameOfPerson = (by: string) =>
  by.startsWith("human:") ? by.slice("human:".length) : by;
export const dayOf = (ts: string) => ts.slice(0, 10);

export function historyLine(entry: {
  version: number;
  ts: string;
  what: string;
  approvedBy: string;
}) {
  return {
    time: `v${entry.version} · ${dayOf(entry.ts).slice(5)}`,
    text: `${entry.what} · ${nameOfPerson(entry.approvedBy)}`,
  };
}

export function statusItems(
  view: TaxonomyView,
): { icon: "list-tree" | "alert"; text: string; title: string }[] {
  if (view.current === undefined)
    return [
      {
        icon: "list-tree",
        text: "No taxonomy yet",
        title: "No taxonomy version has been approved in this project",
      },
    ];
  const themes = view.themes.filter((theme) => !theme.reserved).length;
  const { total, byVersion } = view.summary.reassessment;
  return [
    {
      icon: "list-tree",
      text: `Taxonomy v${view.current} · ${plural(themes, "theme", "themes")}`,
      title:
        view.approvedTs === undefined
          ? `Version ${view.current}`
          : `Version ${view.current}, approved ${dayOf(view.approvedTs)}`,
    },
    {
      icon: "alert",
      text: `${total} need reassessment`,
      title:
        total === 0
          ? "No assignment was made under an older version"
          : `Assignments made under ${versionsPhrase({ total, byVersion })}`,
    },
  ];
}

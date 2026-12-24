/**
 * What the project selects and cites (ADR-0038 decisions 4 and 5), in the words of the mockups
 * (docs/design/mockups/project-cell.js, keyword-dock.js, vocabulary-fixture.js `toggleProject`). Pure: no React, no bridge.
 */

// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { HREF, mapHref, noteHref } from "../../route.ts";

export type ProjectKind = "keyword" | "term" | "theme";

/** A keyword's normal form, a preferred term's `C-nnnn` or a theme's id, in one library of the path (ADR-0027). */
export interface ProjectRef {
  readonly libraryId: string;
  readonly kind: ProjectKind;
  readonly id: string;
}

/** Where the project refers to an item: `kind` is the sort of place (note, map, manuscript, theme, …), `label` names it. */
export interface ProjectPlace {
  readonly kind: string;
  readonly label: string;
  readonly path: string;
}

/** The `inProject` of a row as the server answers it: picked by a person, and every place that cites it. */
export interface ProjectState {
  readonly selected: boolean;
  readonly cited: readonly ProjectPlace[];
}

/** One row of a table that can belong to the project: its name, the library items behind it and their state. */
export interface ProjectItem {
  readonly name: string;
  /** One ref per library that holds the item (the same keyword can live in several libraries of the path). */
  readonly refs: readonly ProjectRef[];
  readonly state: ProjectState;
}

export const NOT_IN_PROJECT: ProjectState = { selected: false, cited: [] };

/** In the project, picked or only cited (`inProjectOf` in the mockup fixture). */
export const inProject = (state: ProjectState): boolean => state.selected || state.cited.length > 0;

/** The state of one row held by several libraries: selected in any, cited wherever any cites it, each place once. */
export function mergeStates(states: readonly (ProjectState | undefined)[]): ProjectState {
  const places = new Map<string, ProjectPlace>();
  let selected = false;
  for (const state of states) {
    if (state === undefined) continue;
    selected = selected || state.selected;
    for (const place of state.cited)
      places.set(`${place.kind}\n${place.path}\n${place.label}`, place);
  }
  return { selected, cited: [...places.values()] };
}

/** A keyword row: the libraries that hold the normal form, each with the state the server gave it. */
export function keywordItem(
  name: string,
  normalForm: string,
  holders: readonly { readonly libraryId: string; readonly inProject?: ProjectState | undefined }[],
): ProjectItem {
  return {
    name,
    refs: holders.map(({ libraryId }) => ({ libraryId, kind: "keyword", id: normalForm })),
    state: mergeStates(holders.map((holder) => holder.inProject)),
  };
}

/** A preferred term row, or a theme row (`kind: "theme"`): one library item; no ref while its library is not known. */
export function singleItem(
  name: string,
  ref: ProjectRef | undefined,
  state: ProjectState | undefined,
): ProjectItem {
  return { name, refs: ref === undefined ? [] : [ref], state: state ?? NOT_IN_PROJECT };
}

/** "note spectrum-loading-hypotheses, theme Variable-amplitude loading" (`where` in the mockup fixture). */
export function placesText(cited: readonly ProjectPlace[]): string {
  return cited.map((place) => `${place.kind} ${place.label}`).join(", ");
}

const places = (count: number) => `${count} ${count === 1 ? "place" : "places"}`;

/** The dock's Project fact. */
export function dockStateText(state: ProjectState): string {
  const count = state.cited.length;
  if (state.selected)
    return count > 0 ? `Selected, and cited in ${places(count)}` : "Selected by you";
  return count > 0 ? `Cited in ${places(count)}` : "Not in this project";
}

/** The dock's toggle: Remove only takes out the person's selection; a cited item stays while it is cited. */
export function dockToggle(state: ProjectState): {
  action: "add" | "remove";
  label: string;
  title: string;
} {
  if (state.selected)
    return { action: "remove", label: "Remove", title: "Remove it from your selection." };
  return {
    action: "add",
    label: "Add",
    title:
      state.cited.length > 0
        ? "Select it too, so it stays in the project if the citations are removed."
        : "Add it to this project.",
  };
}

/** The title of the Project cell (project-cell.js). */
export function cellTitle(state: ProjectState): string {
  const where = placesText(state.cited);
  if (state.selected)
    return where === ""
      ? "Selected for this project. Click to remove."
      : `Selected, and cited in ${where}. Click to remove from your selection.`;
  if (state.cited.length > 0)
    return `In this project: cited in ${where}. Remove the citations to take it out.`;
  return "Add to this project.";
}

export interface ProjectChange {
  readonly action: "add" | "remove";
  readonly refs: readonly ProjectRef[];
}

/**
 * What "toggle" means for several rows (`toggleProject` in the mockup fixture): when any row is neither selected nor
 * cited, the rows are added; otherwise the selected ones are removed. A cited-only row is never removed.
 */
export function planChange(items: readonly ProjectItem[]): ProjectChange | undefined {
  const addable = items.some((item) => !inProject(item.state));
  const rows = addable ? items : items.filter((item) => item.state.selected);
  const refs = rows.flatMap((item) => item.refs);
  return refs.length === 0 ? undefined : { action: addable ? "add" : "remove", refs };
}

/** The label of the multi-selection button: "Add 2 to project", or "Remove 3 from project" when all are in. */
export function bulkLabel(items: readonly ProjectItem[]): string {
  const missing = items.filter((item) => !inProject(item.state)).length;
  return missing > 0 ? `Add ${missing} to project` : `Remove ${items.length} from project`;
}

/** The address a citation link opens, by the sort of place. */
export function placeAddress({ kind, path }: ProjectPlace): string {
  switch (kind) {
    case "note":
      return noteHref(path);
    case "map":
      return mapHref(path);
    case "manuscript":
      return HREF.manuscript;
    case "theme":
    case "taxonomy":
      return HREF.taxonomy;
    case "discover-query":
    case "saved-search":
      return HREF.discover;
    default:
      return HREF.keywords;
  }
}

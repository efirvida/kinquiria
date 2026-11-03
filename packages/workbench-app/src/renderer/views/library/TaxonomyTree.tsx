import { Fragment } from "react";
import { Icon } from "../../ui/Icon";
import { Unavailable } from "../../ui/Unavailable";
import { ProjectToggle } from "./ProjectToggle";
import { type ProjectItem, singleItem } from "./project-selection";
import {
  formsOf,
  type IncludeForm,
  isEmptyTheme,
  type Mode,
  type TaxonomyView,
  type ThemeView,
  type TreeRowState,
} from "./taxonomy";

/** A keyword row of the tree: the keyword or preferred term a theme lists in its Includes, of one theme. */
export interface KeywordPick {
  readonly themeId: string;
  readonly entry: string;
  /** Opened from a row of the tree (that row is selected); else from the dock's Includes or Excludes. */
  readonly inTree: boolean;
}

const RESERVED = ["none", "other", "unclear"] as const;

function ThemeTags({ theme }: { theme: ThemeView }) {
  return (
    isEmptyTheme(theme) && (
      <span className="tag" title="No source matches this theme yet">
        empty
      </span>
    )
  );
}

/**
 * The ONE theme tree (docs/design/mockups/taxonomy.html `table.thv`): themes with their counts and Project cell, the
 * keywords each theme includes under it, the reserved routes, and what is in no route. A row selects its theme; the
 * twisty folds the themes below it; a keyword row opens the keyword in the dock.
 */
export function TaxonomyTree({
  view,
  rows,
  reserved,
  mode,
  selectedId,
  picked,
  showKeywords,
  folded,
  onFold,
  onSelect,
  onOpenKeyword,
  keywordProject,
  keywordLabel,
}: {
  view: TaxonomyView | undefined;
  rows: readonly TreeRowState[];
  reserved: readonly ThemeView[];
  mode: Mode;
  selectedId: string | undefined;
  picked: KeywordPick | undefined;
  showKeywords: boolean;
  folded: ReadonlySet<string>;
  onFold(id: string): void;
  onSelect(id: string): void;
  onOpenKeyword(pick: KeywordPick): void;
  /** What the project selected of a keyword or preferred term of a theme; none while the keywords load. */
  keywordProject(form: IncludeForm): ProjectItem | undefined;
  /** How the library writes the keyword or preferred term; the server only knows its normal form. */
  keywordLabel(form: IncludeForm): string;
}) {
  const summary = view?.summary;
  const routes =
    reserved.length > 0
      ? reserved.map((theme) => ({ id: theme.id, counts: theme.counts }))
      : RESERVED.map((id) => ({ id, counts: { confirmed: 0, proposed: 0 } }));
  const select = (id: string) => (event: React.KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(id);
    }
  };
  return (
    <table
      className={`table thv${showKeywords ? "" : " hide-keywords"}`}
      aria-label="Themes and their sources"
      data-mode={mode}
    >
      <colgroup>
        <col />
        <col style={{ width: 110 }} />
        <col style={{ width: 100 }} />
        <col style={{ width: 112 }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Theme</th>
          <th scope="col" className="r h-confirmed" title="Sources a person placed in the theme">
            <Icon name="user" />
            Confirmed
          </th>
          <th
            scope="col"
            className="r h-proposed col-soft"
            title="Sources the rule or the agent suggests, waiting for a person"
          >
            <Icon name="sparkle" />
            Proposed
          </th>
          <th scope="col">Project</th>
        </tr>
      </thead>
      <tbody>
        <tr className="is-group">
          <td colSpan={4}>Themes · {rows.length}</td>
        </tr>
        {rows.length === 0 && (
          <tr>
            <td colSpan={4}>
              <Unavailable title="Themes">
                {view === undefined
                  ? "The taxonomy is loading."
                  : "This library has no themes yet. New theme creates the first one."}
              </Unavailable>
            </td>
          </tr>
        )}
        {rows.map(({ theme, depth, parent, hidden }) => (
          <Fragment key={theme.id}>
            <tr
              id={`tx-row-${theme.id}`}
              data-level={depth}
              data-theme-label={theme.label}
              aria-selected={picked?.inTree !== true && theme.id === selectedId}
              hidden={hidden}
              tabIndex={0}
              onClick={(event) => {
                // The twisty folds the themes below; the rest of the row selects the theme.
                if ((event.target as Element).closest(".twisty-btn")) onFold(theme.id);
                else onSelect(theme.id);
              }}
              onKeyDown={select(theme.id)}
            >
              <td>
                <span className="cell-lead" style={{ "--lvl": depth } as React.CSSProperties}>
                  {parent ? (
                    <button
                      className="twisty-btn"
                      type="button"
                      aria-expanded={!folded.has(theme.id)}
                      aria-controls={rows
                        .filter((row) => row.theme.parentId === theme.id)
                        .map((row) => `tx-row-${row.theme.id}`)
                        .join(" ")}
                      aria-label={`${folded.has(theme.id) ? "Unfold" : "Fold"} ${theme.label}`}
                    >
                      <Icon
                        name={folded.has(theme.id) ? "chevron-right" : "chevron-down"}
                        className="twisty"
                      />
                    </button>
                  ) : depth > 0 ? (
                    <Icon name="corner-down" />
                  ) : (
                    <span className="twisty-gap" />
                  )}
                  <span className="cell-title">{theme.label}</span>
                  <ThemeTags theme={theme} />
                </span>
              </td>
              <td className="r n-confirmed">{theme.counts.confirmed}</td>
              <td className="r n-proposed col-soft">{theme.counts.proposed}</td>
              <td className="pc-cell">
                <ProjectToggle
                  variant="cell"
                  item={singleItem(
                    theme.label,
                    view?.libraryId === undefined
                      ? undefined
                      : { libraryId: view.libraryId, kind: "theme", id: theme.id },
                    theme.inProject,
                  )}
                />
              </td>
            </tr>
            {formsOf(theme, "includes").map((form) => {
              const project = keywordProject(form);
              const on =
                picked?.inTree === true &&
                picked.themeId === theme.id &&
                picked.entry === form.entry;
              return (
                <tr
                  key={`${theme.id}\n${form.entry}`}
                  className="th-kw-row"
                  data-keyword={keywordLabel(form)}
                  data-of={theme.label}
                  data-level={depth + 1}
                  aria-selected={on}
                  hidden={hidden || folded.has(theme.id)}
                  tabIndex={0}
                  onClick={(event) => {
                    if (!(event.target as Element).closest(".pc"))
                      onOpenKeyword({ themeId: theme.id, entry: form.entry, inTree: true });
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.target === event.currentTarget &&
                      (event.key === "Enter" || event.key === " ")
                    ) {
                      event.preventDefault();
                      onOpenKeyword({ themeId: theme.id, entry: form.entry, inTree: true });
                    }
                  }}
                >
                  <td>
                    <span
                      className="cell-lead"
                      style={{ "--lvl": depth + 1 } as React.CSSProperties}
                    >
                      <Icon name="corner-down" />
                      <Icon name={form.kind === "concept" ? "layers" : "tag"} />
                      <span className="cell-title">{keywordLabel(form)}</span>
                    </span>
                  </td>
                  <td colSpan={2} className="r">
                    <span className="meta tnum">{form.sources} sources</span>
                  </td>
                  <td>
                    {project !== undefined && <ProjectToggle variant="cell" item={project} />}
                  </td>
                </tr>
              );
            })}
          </Fragment>
        ))}
        <tr className="is-group">
          <td colSpan={4}>Reserved routes</td>
        </tr>
        {routes.map((route) => (
          <tr key={route.id} className="is-reserved">
            <td>
              <span className="cell-lead">
                <Icon name="lock" />
                <span className="cell-title" title="Reserved route: it cannot be edited or removed">
                  {route.id}
                </span>
              </span>
            </td>
            <td className="r n-confirmed">{route.counts.confirmed}</td>
            <td className="r n-proposed col-soft">{route.counts.proposed}</td>
            <td />
          </tr>
        ))}
        <tr className="is-group">
          <td colSpan={4}>Not in any route</td>
        </tr>
        <tr>
          <td>
            <span className="cell-title">Not classified</span>
          </td>
          <td colSpan={2} className="r">
            {summary?.notClassified ?? "—"} sources
          </td>
          <td />
        </tr>
        <tr>
          <td>
            <span className="cell-title">Not run</span> <span className="faint">(not_run)</span>
          </td>
          <td colSpan={2} className="r">
            {summary?.notRun ?? "—"} sources
          </td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

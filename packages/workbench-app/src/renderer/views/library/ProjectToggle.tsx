import { normalizeKeyword } from "@kinquiria/library/keywords";
import { useEffect, useMemo, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import {
  bulkLabel,
  cellTitle,
  dockStateText,
  dockToggle,
  inProject,
  mergeStates,
  NOT_IN_PROJECT,
  type ProjectChange,
  type ProjectItem,
  type ProjectState,
  placeRoute,
  placesText,
  planChange,
} from "./project-selection";

const NO_REFS =
  "The library that holds this item could not be read, so it cannot be added to the project yet.";
const ONLY_CITED =
  "They are in the project because they are cited. Remove the citations to take them out.";

/** Writes the project's selection (`keywords.selection.add` / `.remove`); the server answers with `keywords.changed`. */
function useProjectChange() {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (plan: ProjectChange | undefined) => {
    if (plan === undefined || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const items = plan.refs.map(({ libraryId, kind, id }) => ({ libraryId, kind, id }));
      // The server takes at most 200 items per call.
      for (let at = 0; at < items.length; at += 200)
        await bridge.request(
          plan.action === "add" ? "keywords.selection.add" : "keywords.selection.remove",
          { items: items.slice(at, at + 200) },
        );
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
}

function Failure({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <span className="sr-only" role="alert">
      {error}
    </span>
  );
}

/**
 * The one control that adds a keyword, preferred term or theme to the project's selection or takes it out
 * (docs/design/mockups/project-cell.js, keyword-dock.js, library.html): one family, five looks of the same toggle.
 * The row's `inProject` (what the server says the project selected and cites) is the `state` of the item; the
 * component writes through `keywords.selection.*` itself, so a view only re-reads its rows on `keywords.changed`.
 *
 * - `cell`: the Project column of a table row (In project / Cited / + Add on hover);
 * - `dock`: the Project fact of the dock; `cites`: the "Cited in" list under the facts;
 * - `bulk`: "Add N to project" for a multi-selection;
 * - `chips`: the keywords of one work, chosen for the project (reference panel, Discover).
 */
export type ProjectToggleProps =
  | { variant: "cell" | "dock" | "cites"; item: ProjectItem }
  | { variant: "bulk"; items: readonly ProjectItem[] }
  | {
      variant: "chips";
      labels: readonly string[];
      libraryId?: string | undefined;
      discover?: boolean;
    };

export function ProjectToggle(props: ProjectToggleProps) {
  switch (props.variant) {
    case "cell":
      return <ProjectCell item={props.item} />;
    case "dock":
      return <ProjectFact item={props.item} />;
    case "cites":
      return <ProjectCites item={props.item} />;
    case "bulk":
      return <ProjectBulk items={props.items} />;
    case "chips":
      return (
        <ProjectChips
          labels={props.labels}
          libraryId={props.libraryId}
          discover={props.discover === true}
        />
      );
  }
}

function ProjectCell({ item }: { item: ProjectItem }) {
  const { run, busy, error } = useProjectChange();
  const { name, state } = item;
  const where = placesText(state.cited);
  if (state.selected)
    return (
      <>
        <button
          className="pc is-on"
          type="button"
          aria-pressed="true"
          aria-label={`${name} is in the project. Remove it`}
          title={error ?? cellTitle(state)}
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            void run({ action: "remove", refs: item.refs });
          }}
        >
          <Icon name={state.cited.length > 0 ? "link" : "pin"} />
          In project
        </button>
        <Failure error={error} />
      </>
    );
  if (state.cited.length > 0)
    return (
      <span
        className="pc is-cited"
        role="img"
        aria-label={`${name} is in the project because it is cited in ${where}`}
        title={cellTitle(state)}
      >
        <Icon name="link" />
        Cited
      </span>
    );
  const unreachable = item.refs.length === 0;
  return (
    <>
      <button
        className="pc is-add"
        type="button"
        aria-pressed="false"
        aria-label={`Add ${name} to the project`}
        title={unreachable ? unavailableBecause(NO_REFS) : (error ?? cellTitle(state))}
        {...(unreachable ? { "aria-disabled": true } : { disabled: busy })}
        onClick={(event) => {
          event.stopPropagation();
          if (!unreachable) void run({ action: "add", refs: item.refs });
        }}
      >
        <Icon name="plus" />
        Add
      </button>
      <Failure error={error} />
    </>
  );
}

function ProjectFact({ item }: { item: ProjectItem }) {
  const { run, busy, error } = useProjectChange();
  const { name, state } = item;
  const toggle = dockToggle(state);
  const unreachable = item.refs.length === 0 && toggle.action === "add";
  return (
    <>
      <span id="kd-project-state">{dockStateText(state)}</span>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        id="kd-project-toggle"
        title={unreachable ? unavailableBecause(NO_REFS) : (error ?? toggle.title)}
        aria-label={`${toggle.label} ${name} ${toggle.action === "remove" ? "from" : "to"} this project`}
        {...(unreachable ? { "aria-disabled": true } : { disabled: busy })}
        onClick={() => {
          if (!unreachable) void run({ action: toggle.action, refs: item.refs });
        }}
      >
        <Icon name="pin" />
        <span>{toggle.label}</span>
      </button>
      <Failure error={error} />
    </>
  );
}

/** Where the project cites the item: each place links to the view that holds it. */
function ProjectCites({ item }: { item: ProjectItem }) {
  const { cited } = item.state;
  return (
    <ul
      className="kt-cites"
      id="kd-project-cites"
      aria-label="Cited in"
      hidden={cited.length === 0}
    >
      {cited.map((place) => (
        <li key={`${place.kind}\n${place.path}\n${place.label}`}>
          <span className="meta">{place.kind}</span>{" "}
          <a className="wikilink-text" href={HREF[placeRoute(place)]}>
            {place.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

function ProjectBulk({ items }: { items: readonly ProjectItem[] }) {
  const { run, busy, error } = useProjectChange();
  const plan = planChange(items);
  const idle = plan === undefined;
  const reason = items.every((item) => item.refs.length === 0) ? NO_REFS : ONLY_CITED;
  return (
    <>
      <button
        className="btn"
        type="button"
        id="kd-multi-project"
        title={idle ? unavailableBecause(reason) : error}
        {...(idle ? { "aria-disabled": true } : { disabled: busy })}
        onClick={() => void run(plan)}
      >
        <Icon name="pin" />
        <span>{bulkLabel(items)}</span>
      </button>
      <Failure error={error} />
    </>
  );
}

/**
 * The state of each keyword as `keywords.selection.list` gives it: selected ones and cited ones, by normal form. A work
 * that is not in a library yet (Discover) reads the whole path, so a keyword the project already holds shows as chosen.
 */
function useKeywordStates(libraryId: string | undefined) {
  const list = useRequest("keywords.selection.list", libraryId === undefined ? {} : { libraryId });
  useEvent("keywords.changed", list.reload);
  const states = useMemo(() => {
    const found = new Map<string, ProjectState[]>();
    const note = (id: string, state: ProjectState) =>
      found.set(id, [...(found.get(id) ?? []), state]);
    for (const item of list.data?.items ?? [])
      if (item.kind === "keyword") note(item.id, item.inProject);
    for (const item of list.data?.cited ?? [])
      if (item.kind === "keyword") note(item.id, { selected: false, cited: item.cited });
    return new Map([...found].map(([id, held]) => [id, mergeStates(held)]));
  }, [list.data]);
  return { states, error: list.error };
}

/** Shared choices only: organising or merging labels belongs to Vocabulary. */
function ProjectChips({
  labels,
  libraryId,
  discover,
}: {
  labels: readonly string[];
  libraryId: string | undefined;
  discover: boolean;
}) {
  const selection = useKeywordStates(libraryId);
  const { run, busy, error: failed } = useProjectChange();
  const [pressed, setPressed] = useState<string[]>([]);
  const identity = JSON.stringify([labels, libraryId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity represents the complete work and labels
  useEffect(() => setPressed([]), [identity]);
  const stateOf = (label: string) =>
    selection.states.get(normalizeKeyword(label)) ?? NOT_IN_PROJECT;
  const chosen = pressed.filter((label) => !inProject(stateOf(label)));
  const enabled = libraryId !== undefined;
  const note =
    failed ??
    selection.error ??
    (labels.length === 0
      ? "The providers gave no keywords for this work."
      : !enabled
        ? "Import the work to choose its keywords for the project."
        : "Choose the ones that matter to this project. Studying, merging and organising them comes later in Vocabulary.");
  const add = async () => {
    if (libraryId === undefined) return;
    await run({
      action: "add",
      refs: chosen.map((label) => ({ libraryId, kind: "keyword", id: normalizeKeyword(label) })),
    });
    setPressed([]);
  };
  return (
    <>
      <ul
        className="keywords kw-pick"
        id="kw-list"
        aria-label={discover ? "Keywords of this work" : "Keywords"}
      >
        {[...new Set(labels)].map((label) => {
          const state = stateOf(label);
          return (
            <li key={label}>
              {inProject(state) ? (
                <span
                  className="chip chip-selected"
                  title={
                    state.selected
                      ? "In the project’s keywords"
                      : `Cited in ${placesText(state.cited)}`
                  }
                >
                  <Icon name="check" />
                  {label}
                </span>
              ) : (
                <button
                  className="chip"
                  type="button"
                  aria-pressed={chosen.includes(label)}
                  disabled={!enabled || busy || normalizeKeyword(label) === ""}
                  title={enabled ? "Choose for the project’s keywords" : undefined}
                  onClick={() =>
                    setPressed((current) =>
                      current.includes(label)
                        ? current.filter((item) => item !== label)
                        : [...current, label],
                    )
                  }
                >
                  <Icon name="plus" />
                  {label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="kw-foot">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="kw-add"
          disabled={!enabled || chosen.length === 0 || busy}
          onClick={() => void add()}
        >
          {chosen.length ? `Add ${chosen.length} to project keywords` : "Add to project keywords"}
        </button>
        <span className="meta" id="kw-note">
          {note}
        </span>
      </div>
    </>
  );
}

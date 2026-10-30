import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useBridge, useEvent } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { panelId, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import {
  buildKeywordIndex,
  type ConceptView,
  collectKeywordSources,
  conceptByForm,
  conceptTotals,
  type KeywordGroupView,
  type KeywordIndex,
  mostFrequentLabel,
  unboundGroups,
} from "./keywords";
import { EMPTY_SELECTION, move, pick, reconcile, type Selection } from "./selection";
import type { Location } from "./types";

export interface KeywordScreenState {
  readonly index?: KeywordIndex;
  readonly loading: boolean;
  readonly error?: string;
  /** Project concepts; absent while loading or when the list failed (see `conceptsError`). */
  readonly concepts?: readonly ConceptView[];
  readonly conceptsError?: string;
}

type Expansion = "none" | "normal-form" | "concepts";
type KeywordDockTab = "agent" | "keyword" | "review" | "claim";

const DOCK_TABS: readonly TabSpec<KeywordDockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "keyword", label: "Keyword", icon: "tag" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

const EXPANSIONS: readonly Expansion[] = ["none", "normal-form", "concepts"];
const compareText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
const unavailableTitle = (reason: string) => `${reason} Not yet available.`;

export function Keywords({
  path,
  libraryId,
  selection,
  onSelect,
  onStateChange,
}: {
  path: readonly Location[];
  libraryId: string | null;
  selection: Selection;
  onSelect(selection: Selection): void;
  onStateChange(state: KeywordScreenState): void;
}) {
  const bridge = useBridge();
  const [state, setState] = useState<KeywordScreenState>({ loading: true });
  const [filter, setFilter] = useState("");
  const [descending, setDescending] = useState(true);
  const [revision, setRevision] = useState(0);
  const [concepts, setConcepts] = useState<{
    readonly list?: readonly ConceptView[];
    readonly error?: string;
  }>({});
  const [conceptRevision, setConceptRevision] = useState(0);
  const [unboundOnly, setUnboundOnly] = useState(false);
  const deferredFilter = useDeferredValue(filter.trim().toLocaleLowerCase());
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  const sourceLibraryIds = useMemo(
    () =>
      path
        .filter((location) => location.status === "ok" || location.status === "unnamed")
        .map((location) => location.id),
    [path, pathKey],
  );

  useEvent("project.changed", () => {
    setRevision((value) => value + 1);
    setConceptRevision((value) => value + 1);
  });
  useEvent("vocabulary.changed", () => setConceptRevision((value) => value + 1));
  useEvent("library.changed", ({ libraryId: changedId }) => {
    if (libraryId === null ? sourceLibraryIds.includes(changedId) : libraryId === changedId) {
      setRevision((value) => value + 1);
    }
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey and revision are the triggers that reload the sources
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setState({ loading: true });
    const scope = libraryId === null ? {} : { libraryId };
    void collectKeywordSources(bridge, scope, sourceLibraryIds, controller.signal).then(
      (rows) => {
        if (!current) return;
        setState({ index: buildKeywordIndex(rows), loading: false });
      },
      (failure: unknown) => {
        if (!current || controller.signal.aborted) return;
        const error = failure instanceof Error ? failure.message : String(failure);
        setState({ loading: false, error });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [bridge, libraryId, pathKey, revision, sourceLibraryIds]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: conceptRevision is the trigger that reloads the concepts
  useEffect(() => {
    let current = true;
    void bridge.request("vocabulary.concepts.list", {}).then(
      (result) => {
        if (current) setConcepts({ list: result.concepts });
      },
      (failure: unknown) => {
        if (current)
          setConcepts({ error: failure instanceof Error ? failure.message : String(failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, conceptRevision]);

  const screenState = useMemo<KeywordScreenState>(
    () => ({
      ...state,
      ...(concepts.list === undefined ? {} : { concepts: concepts.list }),
      ...(concepts.error === undefined ? {} : { conceptsError: concepts.error }),
    }),
    [state, concepts],
  );
  useEffect(() => onStateChange(screenState), [onStateChange, screenState]);

  const groups = state.index?.groups ?? [];
  const lookup = useMemo(() => conceptByForm(concepts.list ?? []), [concepts.list]);
  const allForms = useMemo(() => groups.map((group) => group.normalForm), [groups]);
  const active = useMemo(() => reconcile(selection, allForms), [selection, allForms]);
  useEffect(() => {
    if (active !== selection && !state.loading) onSelect(active);
  }, [active, onSelect, selection, state.loading]);
  const selectedSet = useMemo(() => new Set(active.selected), [active]);

  const visibleGroups = useMemo(() => {
    const filtered = (unboundOnly ? unboundGroups(groups, lookup) : groups).filter((group) =>
      `${group.normalForm}\n${group.labels.map(({ label }) => label).join("\n")}`
        .toLocaleLowerCase()
        .includes(deferredFilter),
    );
    return descending ? filtered : [...filtered].reverse();
  }, [deferredFilter, descending, groups, lookup, unboundOnly]);
  const visibleForms = useMemo(
    () => visibleGroups.map((group) => group.normalForm),
    [visibleGroups],
  );
  const selectedLocation = path.find((location) => location.id === libraryId);
  const scopeName =
    libraryId === null
      ? "All libraries in the path"
      : selectedLocation?.name || selectedLocation?.id || libraryId;
  const omittedCount =
    libraryId === null
      ? path.filter((location) => location.status !== "ok" && location.status !== "unnamed").length
      : 0;

  return (
    <section className="keywords-view">
      <div className="toolbar is-chips" role="toolbar" aria-label="Keyword filters">
        <label className="field">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder="Filter groups"
            aria-label="Filter keyword groups"
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value)}
          />
        </label>
        <button
          className="chip"
          type="button"
          aria-pressed="false"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Source records do not identify author-declared labels.")}
        >
          <Icon name="pencil" />
          Declared
        </button>
        <button
          className="chip"
          type="button"
          aria-pressed="false"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Inferred-label provenance is not exposed by the source API.")}
        >
          <Icon name="circle-dashed" />
          Inferred
        </button>
        <button
          className="chip"
          type="button"
          aria-pressed={unboundOnly}
          disabled={concepts.list === undefined}
          title={
            concepts.list === undefined
              ? (concepts.error ?? "Concepts are loading.")
              : "Show only groups that no concept holds"
          }
          onClick={() => setUnboundOnly((value) => !value)}
        >
          <Icon name="minus-circle" />
          Unbound
        </button>
        <button
          className="chip"
          type="button"
          aria-pressed="false"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Pending keyword proposals are not exposed by the server.")}
        >
          <Icon name="clock" />
          Has pending proposal
        </button>
        <span className="grow" />
        <span
          className="meta tnum"
          title={`${visibleGroups.length} of ${groups.length} groups shown`}
        >
          {state.loading
            ? "Loading…"
            : state.error
              ? "Unavailable"
              : `${visibleGroups.length} of ${groups.length}`}
        </span>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label="Sort: sources"
          title="Sort: sources"
          onClick={() => setDescending((value) => !value)}
        >
          <Icon name="sort" />
        </button>
      </div>

      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this sub-bar as role=group (docs/design/mockups/keywords.html) */}
      <div className="subbar" role="group" aria-label="Query expansion">
        <span className="subbar-label" id="exp-label">
          Expansion
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this segmented control as role=group (docs/design/mockups/keywords.html) */}
        <div className="seg" role="group" aria-labelledby="exp-label">
          {EXPANSIONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === "normal-form"}
              aria-disabled="true"
              disabled
              title={unavailableTitle(
                "Discovery requests do not expose explicit keyword expansion.",
              )}
            >
              {value}
            </button>
          ))}
        </div>
        <span className="note">
          <Icon name="info" />
          Queries declare their expansion. Nothing expands silently.
        </span>
      </div>

      <div className="table-scroll">
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup marks the table aria-multiselectable (docs/design/mockups/keywords.html) */}
        <table
          className="table kw"
          aria-label={`Keyword groups in ${scopeName}`}
          aria-multiselectable="true"
        >
          <colgroup>
            <col style={{ width: 128 }} />
            <col style={{ width: 152 }} />
            <col style={{ width: 54 }} />
            <col style={{ width: 82 }} />
            <col style={{ width: 152 }} />
            <col style={{ width: 68 }} />
            <col style={{ width: 76 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Normal form</th>
              <th scope="col">Labels as printed</th>
              <th scope="col" className="r">
                Sources
              </th>
              <th scope="col">Declared / inferred</th>
              <th scope="col">Bound concept</th>
              <th scope="col">Origin</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {state.loading && (
              <tr>
                <td colSpan={7} role="status">
                  Loading keyword groups…
                </td>
              </tr>
            )}
            {!state.loading && state.error !== undefined && (
              <tr>
                <td colSpan={7} role="alert">
                  {state.error}
                </td>
              </tr>
            )}
            {!state.loading && state.error === undefined && state.index?.groups.length === 0 && (
              <tr>
                <td colSpan={7}>No keyword labels are recorded in this source set.</td>
              </tr>
            )}
            {!state.loading &&
              state.error === undefined &&
              visibleGroups.map((group) => (
                <KeywordRow
                  key={group.normalForm}
                  group={group}
                  concept={lookup.get(group.normalForm)}
                  conceptsReady={concepts.list !== undefined}
                  conceptsNote={concepts.error ?? "Concepts are loading."}
                  selected={selectedSet.has(group.normalForm)}
                  onPick={(modifiers) =>
                    onSelect(pick(active, visibleForms, group.normalForm, modifiers))
                  }
                  onMove={(delta, extend, row) => {
                    onSelect(move(active, visibleForms, delta, extend));
                    const target =
                      row.parentElement?.children[
                        Math.max(
                          0,
                          Math.min(
                            visibleForms.length - 1,
                            visibleForms.indexOf(group.normalForm) + delta,
                          ),
                        )
                      ];
                    if (target instanceof HTMLElement) target.focus();
                  }}
                />
              ))}
          </tbody>
        </table>
      </div>

      <div className="foot-denom">
        <span className="grow">
          <b>{state.index?.groups.length ?? "—"}</b> keyword groups ·{" "}
          <b>{state.index?.labelCount ?? "—"}</b> labels as printed ·{" "}
          <b>{state.index?.sourceCount ?? "—"}</b> sources,{" "}
          <b>{state.index?.withoutKeywords ?? "—"}</b> without keywords
        </span>
        {omittedCount > 0 && (
          <span className="tag tag-warn" role="status">
            {omittedCount} libraries unavailable; totals may be incomplete
          </span>
        )}
      </div>
    </section>
  );
}

function KeywordRow({
  group,
  concept,
  conceptsReady,
  conceptsNote,
  selected,
  onPick,
  onMove,
}: {
  group: KeywordGroupView;
  concept: ConceptView | undefined;
  conceptsReady: boolean;
  conceptsNote: string;
  selected: boolean;
  onPick(modifiers: { toggle?: boolean; range?: boolean }): void;
  onMove(delta: 1 | -1, extend: boolean, row: HTMLElement): void;
}) {
  const shown = group.labels.slice(0, 2);
  return (
    <tr
      aria-selected={selected}
      tabIndex={0}
      onClick={(event) => onPick({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey })}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onPick({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          onMove(event.key === "ArrowDown" ? 1 : -1, event.shiftKey, event.currentTarget);
        }
      }}
    >
      <td className="nf" title={group.normalForm}>
        {group.normalForm}
      </td>
      <td>
        <div className="lbls">
          <span className="tag tag-solid num" title={`${group.labels.length} labels as printed`}>
            {group.labels.length}
          </span>
          <div className="stack2">
            {shown.map(({ label }) => (
              <span key={label} title={label}>
                {label}
              </span>
            ))}
            {group.labels.length > shown.length && (
              <span>+{group.labels.length - shown.length} more</span>
            )}
          </div>
        </div>
      </td>
      <td className="r">{group.sourceCount}</td>
      <td>
        <span
          className="faint"
          title="The source API does not distinguish declared and inferred labels."
        >
          Not recorded
        </span>
      </td>
      <td>
        {concept === undefined ? (
          <span
            className="faint"
            title={conceptsReady ? "No concept holds this group." : conceptsNote}
          >
            —
          </span>
        ) : (
          // biome-ignore lint/a11y/useValidAnchor: the mockup draws this as a disabled link (role=link, aria-disabled) with no href (docs/design/mockups/keywords.html)
          <a
            className="wikilink is-trunc"
            role="link"
            aria-disabled="true"
            tabIndex={-1}
            title={`Concept ${concept.preferredLabel}`}
          >
            <span>{concept.preferredLabel}</span>
          </a>
        )}
      </td>
      <td>
        <span className="faint" title="Keyword label origin is not exposed by the source API.">
          Not recorded
        </span>
      </td>
      <td>
        <ConceptStatus bound={concept !== undefined} ready={conceptsReady} note={conceptsNote} />
      </td>
    </tr>
  );
}

function ConceptStatus({ bound, ready, note }: { bound: boolean; ready: boolean; note: string }) {
  if (!ready)
    return (
      <span className="st st-sm is-off" title={note}>
        <Icon name="minus-circle" />
        Unavailable
      </span>
    );
  return bound ? (
    <span className="st st-sm is-on">
      <Icon name="check-circle" />
      Bound
    </span>
  ) : (
    <span className="st st-sm is-off" title="No concept holds this group.">
      <Icon name="minus-circle" />
      Unbound
    </span>
  );
}

export function KeywordDock({
  state,
  selection,
  onSelect,
}: {
  state: KeywordScreenState;
  selection: Selection;
  onSelect(selection: Selection): void;
}) {
  const [tab, setTab] = useState<KeywordDockTab>("keyword");
  const groups = state.index?.groups ?? [];
  const picked =
    selection.selected.length > 0
      ? groups.filter((item) => selection.selected.includes(item.normalForm))
      : groups.slice(0, 1);
  const primary = picked.find((item) => item.normalForm === selection.primary) ?? picked[0];

  return (
    <aside className="dock keyword-dock" aria-label="Dock">
      <Tabs<KeywordDockTab>
        prefix="keyword-dock"
        label="Dock panels"
        tabs={DOCK_TABS}
        selected={tab}
        onSelect={setTab}
      />
      {DOCK_TABS.map((item) => (
        <div
          key={item.id}
          className="dock-body"
          role="tabpanel"
          id={panelId("keyword-dock", item.id)}
          aria-labelledby={tabId("keyword-dock", item.id)}
          hidden={tab !== item.id}
        >
          {item.id === "keyword" ? (
            picked.length >= 2 ? (
              <KeywordMulti
                state={state}
                picked={picked}
                primary={primary}
                onClear={() =>
                  onSelect(
                    reconcile(
                      EMPTY_SELECTION,
                      groups.map((g) => g.normalForm),
                    ),
                  )
                }
              />
            ) : (
              <KeywordDetails state={state} group={primary} />
            )
          ) : item.id === "agent" ? (
            <AgentUnavailable />
          ) : (
            <Unavailable title={item.label}>
              {item.id === "review"
                ? "Keyword proposals and review decisions have no server method."
                : "Claim bindings have no server method."}
            </Unavailable>
          )}
        </div>
      ))}
    </aside>
  );
}

type Outcome = { readonly ok: boolean; readonly text: string } | undefined;

const messageOf = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);
const dayOf = (ts: string) => ts.slice(0, 10);

function Outcome({ outcome }: { outcome: Outcome }) {
  if (outcome === undefined) return null;
  return outcome.ok ? (
    <p className="meta" role="status">
      {outcome.text}
    </p>
  ) : (
    <p className="meta" role="alert">
      {outcome.text}
    </p>
  );
}

function KeywordMulti({
  state,
  picked,
  primary,
  onClear,
}: {
  state: KeywordScreenState;
  picked: readonly KeywordGroupView[];
  primary: KeywordGroupView | undefined;
  onClear(): void;
}) {
  const bridge = useBridge();
  const forms = useMemo(() => picked.map((group) => group.normalForm), [picked]);
  const formsKey = JSON.stringify(forms);
  const [name, setName] = useState(() => mostFrequentLabel(picked));
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a different set of groups (formsKey) resets the name
  useEffect(() => {
    setName(mostFrequentLabel(picked));
    setOutcome(undefined);
    // Only a different set of groups resets the name; a reload of the same groups keeps what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formsKey]);
  const lookup = useMemo(() => conceptByForm(state.concepts ?? []), [state.concepts]);

  const bind = () => {
    const touched = new Set(forms.flatMap((form) => lookup.get(form)?.id ?? []));
    const stays = primary === undefined ? undefined : lookup.get(primary.normalForm)?.id;
    setBusy(true);
    setOutcome(undefined);
    bridge
      .request("vocabulary.concept.bind", {
        forms,
        preferredLabel: name.trim(),
        ...(touched.size > 1 && stays !== undefined ? { conceptId: stays } : {}),
      })
      .then(
        (result) =>
          setOutcome({
            ok: true,
            text: result.replay
              ? "These groups already are one concept."
              : `${forms.length} groups are bound as one concept.`,
          }),
        (failure: unknown) => setOutcome({ ok: false, text: messageOf(failure) }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div id="kd-multi">
      <div className="dock-head">
        <h2>{picked.length} groups selected</h2>
        <button className="btn btn-ghost btn-sm" type="button" id="kd-clear" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="kd-multi-groups">
          <h3 className="ref-label" id="kd-multi-groups">
            Groups <span className="count">{picked.length}</span>
          </h3>
          <ul className="kd-labels">
            {picked.map((group) => (
              <li key={group.normalForm}>
                <div className="kd-label-row">
                  <span className="kd-label">{group.normalForm}</span>
                  <span className="meta tnum">{group.sourceCount} sources</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="ref-sec" aria-labelledby="kd-multi-bind">
          <h3 className="ref-label" id="kd-multi-bind">
            Bind as one concept
          </h3>
          <p className="meta">
            Every label that folds to one of these groups becomes one concept, in any library of the
            path. Only a person can approve a binding.
          </p>
          <label className="field-label" htmlFor="kd-concept-name">
            Concept name
          </label>
          <input
            className="input"
            id="kd-concept-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <div className="kd-actions">
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || name.trim() === ""}
              onClick={bind}
            >
              <Icon name="link" />
              Bind as one concept
            </button>
          </div>
          <Outcome outcome={outcome} />
          <p className="append-note">
            <Icon name="history" />
            <span>
              The binding is recorded with your name and stays in history. Splitting adds a new
              entry; it never edits or deletes the old one.
            </span>
          </p>
        </section>
      </div>
    </div>
  );
}

function KeywordDetails({
  state,
  group,
}: {
  state: KeywordScreenState;
  group: KeywordGroupView | undefined;
}) {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const normalForm = group?.normalForm;
  // biome-ignore lint/correctness/useExhaustiveDependencies: normalForm is the trigger that clears the outcome
  useEffect(() => setOutcome(undefined), [normalForm]);
  if (state.loading) return <Unavailable title="Keyword">Keyword groups are loading.</Unavailable>;
  if (state.error !== undefined) return <Unavailable title="Keyword">{state.error}</Unavailable>;
  if (group === undefined)
    return <Unavailable title="Keyword">Select a keyword group to inspect its labels.</Unavailable>;

  const concept = conceptByForm(state.concepts ?? []).get(group.normalForm);
  const conceptsReady = state.concepts !== undefined;
  const totals =
    concept === undefined ? undefined : conceptTotals(concept, state.index?.groups ?? []);
  const others = concept?.forms.filter((form) => form !== group.normalForm) ?? [];
  const split = () => {
    if (concept === undefined) return;
    setBusy(true);
    setOutcome(undefined);
    bridge
      .request("vocabulary.concept.unbind", { conceptId: concept.id, form: group.normalForm })
      .then(
        () =>
          setOutcome({
            ok: true,
            text: `${group.normalForm} is out of ${concept.preferredLabel}.`,
          }),
        (failure: unknown) => setOutcome({ ok: false, text: messageOf(failure) }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div id="kd-single">
      <div className="dock-head">
        <h2 className="kd-title" title={group.normalForm}>
          {group.normalForm}
        </h2>
        <ConceptStatus
          bound={concept !== undefined}
          ready={conceptsReady}
          note={state.conceptsError ?? "Concepts are loading."}
        />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Keyword group actions are not exposed by the server.")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="kd-labels">
          <p className="meta">
            Normal form of {group.labels.length} labels · {group.sourceCount} sources
          </p>
          <h3 className="ref-label" id="kd-labels">
            Labels as printed <span className="count">{group.labels.length}</span>
          </h3>
          <ul className="kd-labels">
            {group.labels.map((item) => (
              <li key={item.label}>
                <div className="kd-label-row">
                  <span className="kd-label">{item.label}</span>
                  <span className="meta tnum">{item.sourceCount} sources</span>
                </div>
                <div className="kd-from">
                  <span className="tag">Source metadata</span>
                  <span className="meta">Original label provenance is not recorded.</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="ref-sec" aria-labelledby="kd-concept">
          <h3 className="ref-label" id="kd-concept">
            Bound concept
          </h3>
          {concept === undefined || totals === undefined ? (
            <p className="meta">
              {conceptsReady
                ? "No concept holds this group."
                : (state.conceptsError ?? "Concepts are loading.")}
            </p>
          ) : (
            <>
              {/* biome-ignore lint/a11y/useValidAnchor: the mockup draws this as a disabled link (role=link, aria-disabled) with no href (docs/design/mockups/keywords.html) */}
              <a
                className="wikilink"
                role="link"
                aria-disabled="true"
                tabIndex={-1}
                title={`Concept ${concept.preferredLabel}`}
              >
                {concept.preferredLabel}
              </a>
              <p className="meta" style={{ marginTop: 6 }}>
                Approved by {concept.createdBy} on {dayOf(concept.createdTs)}.
                {others.length > 0 && (
                  <>
                    {" "}
                    The concept also holds{" "}
                    {others.map((form, position) => (
                      <span key={form}>
                        {position > 0 && " "}
                        <span className="lb">{form}</span>
                      </span>
                    ))}
                    :
                  </>
                )}{" "}
                {totals.groups.length} groups, {totals.labelCount} labels, {totals.sourceCount}{" "}
                sources.
              </p>
            </>
          )}
          <div className="kd-actions">
            <button
              className="btn btn-primary"
              type="button"
              aria-disabled="true"
              disabled
              title={unavailableTitle(
                "Choosing an existing concept to bind this group to has no control in the mockup.",
              )}
            >
              <Icon name="link" />
              Bind to concept…
            </button>
            <button
              className="btn"
              type="button"
              disabled={concept === undefined || busy}
              title="Take this group out of its concept"
              onClick={split}
            >
              <Icon name="split" />
              Split binding…
            </button>
          </div>
          <Outcome outcome={outcome} />
          <p className="append-note">
            <Icon name="history" />
            <span>
              The earlier binding stays in history. Splitting adds a new entry; it never edits or
              deletes the old one.
            </span>
          </p>
        </section>

        <section className="ref-sec" aria-labelledby="kd-hist">
          <h3 className="ref-label" id="kd-hist">
            History <span className="count">{concept?.history.length ?? 0}</span>
          </h3>
          <ul className="hist">
            {(concept?.history ?? [])
              .slice()
              .reverse()
              .map((event, position) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: events carry no id and a timestamp may repeat
                <li key={`${event.ts}-${position}`}>
                  <time>{dayOf(event.ts)}</time>
                  <span className={position === 0 ? "is-now" : undefined}>
                    {event.detail} · {event.approvedBy}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      </div>
      <div className="dock-foot">
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          aria-disabled="true"
          disabled
          title={unavailableTitle("The Vocabulary agent has no server task method.")}
        >
          <Icon name="sparkle" />
          Ask the agent for synonyms
        </button>
        <span className="meta">
          Answers arrive as{" "}
          {/* biome-ignore lint/a11y/useValidAnchor: the mockup draws this as a disabled link (role=link, aria-disabled) with no href (docs/design/mockups/keywords.html) */}
          <a
            role="link"
            aria-disabled="true"
            tabIndex={-1}
            title={unavailableTitle(
              "Keyword proposals and the review queue have no server method.",
            )}
          >
            proposals in the queue
          </a>
          .
        </span>
      </div>
    </div>
  );
}

function AgentUnavailable() {
  return (
    <>
      <div className="dock-head">
        <h2>Vocabulary</h2>
        <span className="chip">Unavailable</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Session options"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Agent session options have no server method.")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Vocabulary agent">
          Agent sessions and proposal generation have no server method.
        </Unavailable>
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor="keyword-prompt">
            Message the agent
          </label>
          <textarea
            className="textarea"
            id="keyword-prompt"
            rows={2}
            placeholder="Message the agent. Type @ to mention a keyword, concept or reference."
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor="keyword-model">
              Model
            </label>
            <select className="select" id="keyword-model" disabled>
              <option>Model unavailable</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              aria-disabled="true"
              disabled
              title={unavailableTitle("Agent messages cannot be sent without an agent service.")}
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="composer-hint">Agent messaging is not yet available.</p>
      </div>
    </>
  );
}

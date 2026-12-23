import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import {
  bulkLabel,
  inProject,
  type ProjectChange,
  type ProjectItem,
  placeRoute,
  placesText,
  planChange,
} from "./project-selection";

/** Writes the project's selection (`keywords.selection.add` / `.remove`); the server answers with `keywords.changed`. */
export function useProjectChange() {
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

/** The library that holds the row could not be read, so there is nothing to select in it. */
const useNoRefs = () => {
  const { t } = useLingui();
  return t`The library that holds it could not be read.`;
};

/**
 * The Project column of every table whose rows can belong to the project (project-cell.js, ADR-0038): at rest it says the
 * state in words; the hovered or focused row offers the one action. What is cited stays while it is cited.
 */
export function ProjectCell({ item }: { item: ProjectItem }) {
  const { t } = useLingui();
  const noRefs = useNoRefs();
  const { run, busy, error } = useProjectChange();
  const { name, state, refs } = item;
  const where = placesText(state.cited);
  if (state.selected)
    return (
      <span className="pc-box">
        <span className="pc is-on" title={where === "" ? undefined : t`Also cited in ${where}`}>
          <Icon name={where === "" ? "pin" : "link"} />
          <Trans>In project</Trans>
        </span>
        <button
          className="pc is-act"
          type="button"
          aria-label={t`Remove ${name} from the project`}
          title={error}
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            void run({ action: "remove", refs });
          }}
        >
          <Icon name="x" />
          <Trans>Remove</Trans>
        </button>
        <Failure error={error} />
      </span>
    );
  if (where !== "")
    return (
      <span
        className="pc is-cited"
        title={t`In this project because it is cited in ${where}. Remove the citations to take it out.`}
      >
        <Icon name="link" />
        <Trans>Cited</Trans>
      </span>
    );
  return (
    <>
      <button
        className="pc is-act"
        type="button"
        aria-label={t`Add ${name} to the project`}
        title={refs.length === 0 ? noRefs : error}
        disabled={busy || refs.length === 0}
        onClick={(event) => {
          event.stopPropagation();
          void run({ action: "add", refs });
        }}
      >
        <Icon name="plus" />
        <Trans>Add</Trans>
      </button>
      <Failure error={error} />
    </>
  );
}

/** Details: whether it is in the project, and why. */
export function ProjectLine({ item }: { item: ProjectItem }) {
  const { state } = item;
  return (
    <p className="kt-line" id="kd-project-state">
      {state.selected ? (
        <>
          <Icon name="pin" />
          <Trans>In this project, chosen by you</Trans>
        </>
      ) : inProject(state) ? (
        <>
          <Icon name="link" />
          <Trans>In this project because it is cited</Trans>
        </>
      ) : (
        <Trans>Not in this project</Trans>
      )}
    </p>
  );
}

/** Details: the button that adds it or takes it out. What is only cited has none: the citations hold it. */
export function ProjectButton({ item }: { item: ProjectItem }) {
  const noRefs = useNoRefs();
  const { run, busy, error } = useProjectChange();
  const { state, refs } = item;
  if (!state.selected && inProject(state)) return null;
  return (
    <>
      <button
        className={state.selected ? "btn" : "btn btn-primary"}
        type="button"
        id="kd-project-toggle"
        title={refs.length === 0 ? noRefs : error}
        disabled={busy || refs.length === 0}
        onClick={() => void run({ action: state.selected ? "remove" : "add", refs })}
      >
        <Icon name={state.selected ? "x" : "pin"} />
        {state.selected ? <Trans>Remove from project</Trans> : <Trans>Add to project</Trans>}
      </button>
      <Failure error={error} />
    </>
  );
}

/** Details, *Used in*: where the project cites it; each place links to the view that holds it. */
export function ProjectUses({ item }: { item: ProjectItem }) {
  const { cited } = item.state;
  if (cited.length === 0)
    return (
      <p className="ref-line">
        <Trans>Nothing in this project cites it.</Trans>
      </p>
    );
  return (
    <>
      <ul className="kt-list" id="kd-project-cites">
        {cited.map((place) => (
          <li key={`${place.kind}\n${place.path}\n${place.label}`}>
            <a className="wikilink-text" href={HREF[placeRoute(place)]}>
              {place.label}
            </a>
            <span className="kt-count">{place.kind}</span>
          </li>
        ))}
      </ul>
      <p className="ref-line">
        <Trans>It stays in the project while it is cited.</Trans>
      </p>
    </>
  );
}

/** Several rows at once: "Add N to project", or "Remove from project" when all are in. */
export function ProjectBulk({ items }: { items: readonly ProjectItem[] }) {
  const { t } = useLingui();
  const noRefs = useNoRefs();
  const { run, busy, error } = useProjectChange();
  const plan = planChange(items);
  const reason = items.every((item) => item.refs.length === 0)
    ? noRefs
    : t`They are in the project because they are cited. Remove the citations to take them out.`;
  return (
    <>
      <button
        className="btn"
        type="button"
        id="kd-multi-project"
        title={plan === undefined ? reason : error}
        disabled={busy || plan === undefined}
        onClick={() => void run(plan)}
      >
        <Icon name="pin" />
        <span>{bulkLabel(items)}</span>
      </button>
      <Failure error={error} />
    </>
  );
}

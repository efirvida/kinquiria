import { useCallback, useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { ShowMore } from "../../ui/ShowMore";
import { SourceName } from "./InferredProposals";
import { useKeywordLibrary } from "./KeywordDock";
import { ThemeEditorModal } from "./ThemeEditorModal";
import {
  checkedAgainst,
  nameOfPerson,
  parentPhrase,
  pendingThemes,
  proposedOn,
  type ThemeProposalView,
} from "./taxonomy";
import type { Location } from "./types";

export interface ThemeProposalsState {
  /** The ones that wait for a person: the number every count of the queue shows; undefined until the first answer. */
  readonly pending: readonly ThemeProposalView[] | undefined;
  /** What the section lists: the pending ones and those a person accepted in this visit. */
  readonly shown: readonly ThemeProposalView[];
  /** The name of the theme saved from a proposal accepted in this visit: the row stays to say so, as the mockup draws it. */
  readonly saved: ReadonlyMap<string, string>;
  readonly error: string | undefined;
  readonly busy: boolean;
  /** The proposal whose Accept… editor is open. */
  readonly accepting: ThemeProposalView | undefined;
  accept(proposal: ThemeProposalView): void;
  closeAccept(): void;
  accepted(proposal: ThemeProposalView, themeName: string): void;
  reject(proposal: ThemeProposalView): void;
  fail(message: string): void;
}

/**
 * The agent's theme proposals (`taxonomy.themes.list`). They arrive when the task answers
 * (`vocabulary.proposals.changed`) and leave when a person saves a theme from one (`taxonomy.changed`) or rejects it.
 * Only a person's click decides.
 */
export function useThemeProposals(libraryId: string | undefined): ThemeProposalsState {
  const bridge = useBridge();
  const list = useRequest("taxonomy.themes.list", libraryId === undefined ? {} : { libraryId });
  useEvent("vocabulary.proposals.changed", list.reload);
  useEvent("taxonomy.changed", list.reload);
  const [accepting, setAccepting] = useState<ThemeProposalView>();
  const [saved, setSaved] = useState<ReadonlyMap<string, string>>(new Map());
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const all = list.data?.proposals;
  const { reload } = list;
  return {
    pending: all === undefined ? undefined : pendingThemes(all),
    shown: (all ?? []).filter((proposal) => proposal.state === "pending" || saved.has(proposal.id)),
    saved,
    error: failure ?? list.error,
    busy,
    accepting,
    accept: useCallback((proposal) => {
      setFailure(undefined);
      setAccepting(proposal);
    }, []),
    closeAccept: useCallback(() => setAccepting(undefined), []),
    accepted: useCallback(
      (proposal, themeName) => {
        setSaved((current) => new Map(current).set(proposal.id, themeName));
        setAccepting(undefined);
        reload();
      },
      [reload],
    ),
    reject: useCallback(
      (proposal) => {
        setBusy(true);
        setFailure(undefined);
        bridge
          .request("taxonomy.themes.reject", { id: proposal.id, libraryId: proposal.libraryId })
          .then(
            () => reload(),
            (error: unknown) => {
              setFailure(messageOf(error));
              reload();
            },
          )
          .finally(() => setBusy(false));
      },
      [bridge, reload],
    ),
    fail: useCallback((message) => {
      setAccepting(undefined);
      setFailure(message);
    }, []),
  };
}

function Chips({ label, forms }: { label: string; forms: readonly string[] }) {
  if (forms.length === 0) return null;
  return (
    <p className="rq-meta">
      <span>{label}</span>
      {forms.map((form) => (
        <span className="tag" key={form}>
          {form}
        </span>
      ))}
    </p>
  );
}

/** One quote the proposal was checked against, cited as the inferred keywords cite theirs (surname and year · field). */
function Quote({
  proposal,
  at,
  hidden,
}: {
  proposal: ThemeProposalView;
  at: number;
  hidden: boolean;
}) {
  const item = proposal.evidence[at];
  if (item === undefined) return null;
  return (
    <p className="rq-meta" hidden={hidden} id={at === 0 ? undefined : `rq-${proposal.id}-q${at}`}>
      <span className="rq-why">
        <q>{item.quote}</q>
      </span>
      <span>
        <SourceName qualifiedRef={item.ref} /> · {item.field}
      </span>
    </p>
  );
}

/**
 * keyword-review.html, Proposed themes: "Add theme <name>" with the model, where it would sit, the definition, the
 * Includes and Excludes, the rationale and the quotes it was checked against. Accept… opens the one theme editor,
 * prefilled; Reject takes the row out of the queue. Nothing is created until a person saves.
 */
export function ThemeProposalRow({
  proposal,
  state,
  locked,
  reason,
}: {
  proposal: ThemeProposalView;
  state: ThemeProposalsState;
  locked: boolean;
  reason: string | undefined;
}) {
  const id = `rq-${proposal.id}`;
  const taxonomy = useRequest("taxonomy.get", { libraryId: proposal.libraryId });
  useEvent("taxonomy.changed", taxonomy.reload);
  const [open, setOpen] = useState(false);
  const more = proposal.evidence.slice(1).map((_, at) => `${id}-q${at + 1}`);
  const done = state.saved.get(proposal.id);
  const stopped = locked || state.busy;
  return (
    <article
      className={`rq is-agent-item${done === undefined ? "" : " is-decided"}`}
      aria-labelledby={id}
      data-proposal={proposal.id}
    >
      <div className="rq-main">
        <h3 className="rq-title" id={id}>
          <Icon name="list-tree" />
          Add theme <span className="lb">{proposal.name}</span>
        </h3>
        <p className="rq-meta">
          <span className="tag tag-agent">
            <Icon name="sparkle" />
            agent · {proposal.model}
          </span>
          <span>
            {taxonomy.data === undefined ? "" : parentPhrase(proposal, taxonomy.data.themes)}
          </span>
          <span>{proposedOn(proposal)}</span>
        </p>
        <p className="rq-why">{proposal.definition}</p>
        <Chips label="Includes" forms={proposal.includes} />
        <Chips label="Excludes" forms={proposal.excludes ?? []} />
        <p className="rq-why">
          <span className="tag">rationale</span> {proposal.rationale}
        </p>
        <p className="rq-meta">
          <span>{checkedAgainst(proposal)}</span>
        </p>
        {proposal.evidence.map((item, at) => (
          <Quote
            key={`${item.ref}|${item.field}|${item.quote}`}
            proposal={proposal}
            at={at}
            hidden={at > 0 && !open}
          />
        ))}
        {proposal.evidence.length > 1 && (
          <ShowMore
            expanded={open}
            controls={more.join(" ")}
            collapsedLabel={`Show all ${proposal.evidence.length}`}
            expandedLabel="Show fewer"
            onToggle={() => setOpen((on) => !on)}
          />
        )}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div; a fieldset would add its own box and legend. */}
      <div className="rq-actions" role="group" aria-label="Decide (a person only)">
        {done !== undefined ? (
          <span className="st st-sm is-on">
            <Icon name="check-circle" />
            Accepted as theme <b>{done}</b>
            {proposal.decidedBy !== undefined && ` · ${nameOfPerson(proposal.decidedBy)}`}
            {proposal.decidedTs !== undefined && ` · ${proposal.decidedTs.slice(0, 10)}`}
          </span>
        ) : (
          <>
            <button
              className="btn btn-sm btn-primary"
              type="button"
              aria-haspopup="dialog"
              disabled={stopped}
              title={
                reason ??
                "Accept: choose the name, parent, Includes and Excludes in the theme editor, then it is recorded with your name and the date"
              }
              onClick={() => state.accept(proposal)}
            >
              <Icon name="check" />
              Accept…
            </button>
            <button
              className="btn btn-sm"
              type="button"
              disabled={stopped}
              title={reason ?? "Reject: the proposal leaves the queue; who and when are recorded"}
              onClick={() => state.reject(proposal)}
            >
              <Icon name="x" />
              Reject
            </button>
          </>
        )}
      </div>
    </article>
  );
}

/** The section's empty state, as the mockup draws it. */
export function NoThemeProposals() {
  return (
    <article className="rq">
      <div className="rq-main">
        <p className="rq-note is-plain">
          <Icon name="info" />
          <span>
            No theme proposals. Ask the agent from <a href={HREF.taxonomy}>Taxonomy</a>.
          </span>
        </p>
      </div>
    </article>
  );
}

/**
 * Accept… opens the one theme editor (ThemeEditorModal, as Taxonomy does), prefilled from the proposal. It opens once the
 * library's themes and keywords are known; saving creates the theme and marks the proposal accepted in the same call.
 */
export function AcceptTheme({
  proposal,
  state,
  path,
}: {
  proposal: ThemeProposalView;
  state: ThemeProposalsState;
  path: readonly Location[];
}) {
  const taxonomy = useRequest("taxonomy.get", { libraryId: proposal.libraryId });
  const keywords = useKeywordLibrary(path, proposal.libraryId);
  const { fail } = state;
  const failure = taxonomy.error ?? keywords.state.error ?? keywords.state.conceptsError;
  useEffect(() => {
    if (failure !== undefined) fail(failure);
  }, [failure, fail]);
  if (
    taxonomy.data === undefined ||
    keywords.state.loading ||
    keywords.state.concepts === undefined
  )
    return null;
  return (
    <ThemeEditorModal
      view={taxonomy.data}
      theme={undefined}
      proposal={proposal}
      libraryId={proposal.libraryId}
      groups={keywords.groups}
      keywords={{ loading: false, error: undefined }}
      onCancel={state.closeAccept}
      onSaved={(_themeId, label) => state.accepted(proposal, label)}
    />
  );
}

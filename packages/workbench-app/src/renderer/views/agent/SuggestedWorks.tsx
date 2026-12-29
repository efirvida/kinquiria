import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { ProposalHead, SuggestionCheck } from "../../ui/Diff";
import { Icon } from "../../ui/Icon";
import { clock } from "../../ui/when";
import { workMeta } from "../discover/found";
import { LibraryChoice } from "../library/LibraryChoice";
import { isWritable, nameOf } from "../library/types";

type Proposed = NonNullable<Methods["discover.proposed"]["result"]["proposed"]>;
type Work = Proposed["works"][number];

/** What the person decided, in the place of the card. */
function Decided({ decision, library }: { decision: Proposed["decision"]; library: string }) {
  const accepted = decision?.status === "accepted";
  const added = decision?.added ?? 0;
  return (
    <p className="saved-line is-answer" role="status">
      <Icon name={accepted ? "check-circle" : "minus-circle"} />
      <span>
        {accepted ? (
          <>
            {plural(added, { one: "Added # work to", other: "Added # works to" })} {library}.{" "}
            {plural(added, {
              one: "Nothing cites it yet.",
              other: "Nothing cites them yet.",
            })}
          </>
        ) : (
          <Trans>Rejected. Nothing was added.</Trans>
        )}
      </span>
    </p>
  );
}

/** One work: what it is, why the agent proposes it and what the agent had read of it. */
function WorkChoice({
  work: { work, reason, packet },
  checked,
  disabled,
  onChange,
}: {
  work: Work;
  checked: boolean;
  disabled: boolean;
  onChange(checked: boolean): void;
}) {
  const held = work.library !== null;
  return (
    <label className="choice">
      <input
        type="checkbox"
        checked={checked && !held}
        disabled={disabled || held}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <b>{work.title ?? work.doi ?? work.key}</b>
        <span className="meta">{workMeta(work)}</span>
        <span className="meta">
          {held ? (
            <Trans>In your library</Trans>
          ) : (
            <>
              {reason}{" "}
              {packet === "with_abstract" ? (
                <Trans>The agent read its abstract.</Trans>
              ) : (
                <Trans>The agent read only its title.</Trans>
              )}
            </>
          )}
        </span>
      </span>
    </label>
  );
}

/**
 * Works the agent proposes for what the library does not say, each one taken or left by the person (ADR-0018 decision 20;
 * agent.html, `data-card="import"`). With several libraries the person says which one they go to.
 */
export function SuggestedWorks({ proposalId }: { proposalId: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const title = useId();
  const { data, error, reload } = useRequest("discover.proposed", { proposalId });
  const libraries = useRequest("library.libraries", {});
  const [left, setLeft] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [failure, setFailure] = useState<string>();
  useEvent("discover.changed", reload);
  useEvent("library.changed", reload);
  const proposed = data?.proposed ?? undefined;
  if (proposed === undefined)
    return error === undefined ? null : (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {error}
      </p>
    );
  const path = libraries.data?.path ?? [];
  const { gap, works, decision, ts } = proposed;
  if (decision !== undefined) {
    const place = path.find(({ id }) => id === decision.libraryId);
    return (
      <Decided
        decision={decision}
        library={place === undefined ? (decision.libraryId ?? "") : nameOf(place)}
      />
    );
  }
  const open = works.filter(({ work }) => work.library === null);
  const chosen = open.filter(({ work }) => !left.includes(work.key));
  const writable = path.filter(isWritable);
  const decide = async (params: { decision: "accept" | "reject"; libraryId?: string }) => {
    setBusy(true);
    setFailure(undefined);
    try {
      const { problems } = await bridge.request("discover.proposed.decide", {
        proposalId,
        ...params,
        ...(params.decision === "accept" ? { keys: chosen.map(({ work }) => work.key) } : {}),
      });
      if (problems.length > 0) setFailure(problems.join(" · "));
    } catch (problem) {
      setFailure(messageOf(problem));
    }
    setBusy(false);
    setChoosing(false);
    reload();
  };
  const accept = () => {
    const [only] = writable;
    if (writable.length === 1 && only !== undefined)
      void decide({ decision: "accept", libraryId: only.id });
    else setChoosing(true);
  };
  return (
    <section className="proposal" aria-labelledby={title}>
      <ProposalHead
        what={<Trans>works for your library</Trans>}
        end={<span className="when">{clock(ts)}</span>}
      >
        <Trans>Agent proposes</Trans>
      </ProposalHead>
      <h2 className="note-title" id={title}>
        {plural(open.length, {
          one: "Add # work to your library?",
          other: "Add # works to your library?",
        })}
      </h2>
      <p className="note-body">
        <Trans>What is missing: {gap}</Trans>
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the list as a group of choices */}
      <div className="choices" role="group" aria-label={t`Works to add`}>
        {works.map((one) => (
          <WorkChoice
            key={one.work.key}
            work={one}
            checked={!left.includes(one.work.key)}
            disabled={busy}
            onChange={(checked) =>
              setLeft((now) =>
                checked ? now.filter((key) => key !== one.work.key) : [...now, one.work.key],
              )
            }
          />
        ))}
      </div>
      {failure !== undefined && (
        <SuggestionCheck icon="alert" warn>
          {failure}
        </SuggestionCheck>
      )}
      <div className="card-actions">
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || chosen.length === 0}
          onClick={accept}
        >
          <Trans>Accept</Trans>
        </button>
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() => void decide({ decision: "reject" })}
        >
          <Trans>Reject</Trans>
        </button>
      </div>
      {choosing && (
        <LibraryChoice
          path={path}
          start={writable[0]?.id}
          note={
            <Trans>
              Each one becomes a reference in the library you choose. Nothing else is added.
            </Trans>
          }
          onAdd={(libraryId) => decide({ decision: "accept", libraryId })}
          onCancel={() => setChoosing(false)}
        >
          <ul className="lit-adding" aria-label={t`Works to add`}>
            {chosen.map(({ work }) => (
              <li key={work.key}>{work.title ?? work.doi ?? work.key}</li>
            ))}
          </ul>
        </LibraryChoice>
      )}
    </section>
  );
}

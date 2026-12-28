import { labelledText, sameEquation } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import { ChooseDialog } from "../../ui/ChooseDialog";
import { dateText } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { proofWords } from "../../ui/proof-words";
import type { HostApi } from "../types";

export type Tied = Methods["proofs.ties"]["result"]["ties"][number];

/** The two texts a person compares: what the manuscript says and what Lean proves, with what its words mean. */
function Pair({
  equation,
  states,
  terms,
}: {
  equation: string;
  states: string;
  terms: readonly string[];
}) {
  return (
    <>
      <h3>
        <Trans>The equation</Trans>
      </h3>
      <pre className="pick-code">{equation}</pre>
      <h3>
        <Trans>The theorem</Trans>
      </h3>
      <pre className="pick-code">{states}</pre>
      {terms.length > 0 && (
        <>
          <h3>
            <Trans>The definitions it uses</Trans>
          </h3>
          <pre className="pick-code">{terms.join("\n\n")}</pre>
        </>
      )}
    </>
  );
}

/** Which theorem proves an equation, and whether the two state the same (files-manuscript.html #tie, ADR-0085). */
export function TieTheorem({
  label,
  text,
  file,
  path,
  before,
  host,
  onTied,
  onClose,
}: {
  label: string;
  /** The open file as it is on screen. */
  text: string;
  /** The file of the manuscript that has the equation, when it is another. */
  file: string | undefined;
  path: string;
  /** The theorem it was tied to. */
  before: Tied | undefined;
  host: HostApi;
  onTied(): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("proofs.list", {});
  const other = useRequest("manuscript.read", file === undefined ? null : { path: file });
  const equation = labelledText(file === undefined ? text : (other.data?.text ?? ""), label);
  const rows = (data?.theorems ?? []).map((theorem) => ({
    ...theorem,
    key: JSON.stringify([theorem.path, theorem.name]),
    meta: theorem.path,
  }));
  return (
    <ChooseDialog
      title={t`Which theorem proves ${label}?`}
      about={t`Lean checks the proof. It cannot tell whether the theorem is about the same thing: read the hypotheses too.`}
      search={t`Search your theorems`}
      action={t`They state the same`}
      rows={rows.filter(({ name, meta }) =>
        `${name} ${meta}`.toLowerCase().includes(query.trim().toLowerCase()),
      )}
      first={before && JSON.stringify([before.path, before.name])}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error ?? other.error}
      empty={t`No proofs yet. A theorem of a Lean file is here once Lean has checked it.`}
      ready={equation !== undefined}
      beside={({ states, terms }) =>
        equation !== undefined && (
          <section
            className="ms-tied ms-pair"
            aria-label={t`The equation and the theorem`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard reaches it.
            tabIndex={0}
          >
            <Pair equation={equation} states={states} terms={terms} />
          </section>
        )
      }
      onPick={async (theorem) => {
        if (equation === undefined) return;
        await host.request("proofs.tie", {
          path,
          label,
          equation,
          theorem: { path: theorem.path, name: theorem.name },
        });
        onTied();
      }}
      onClose={onClose}
    />
  );
}

/** An equation, the theorem that proves it, and whether each is still what was compared (#equation and the others). */
export function EquationDetails({
  tie,
  text,
  path,
  host,
  onCompare,
  onUntied,
}: {
  tie: Tied;
  /** The open file as it is on screen; the equation may be in another. */
  text: string;
  path: string;
  host: HostApi;
  onCompare(): void;
  onUntied(): void;
}) {
  const { t } = useLingui();
  const [failure, setFailure] = useState<string>();
  const { label, name, state, lean = "", states, terms, by } = tie;
  const now = labelledText(text, label) ?? tie.now ?? tie.equation;
  const changed = !sameEquation(now, tie.equation);
  const day = dateText(new Date(tie.at));
  const warnings = [
    ...(changed ? [t`The equation is not the one that was compared with the theorem`] : []),
    ...(state === "proved" ? [] : [proofWords({ ...tie, state })]),
  ];
  return (
    <>
      <p className="meta">
        <Trans>Equation {label}</Trans>
      </p>
      <p className="fx-title">{name}</p>
      <p className="meta">{tie.path}</p>
      {state === "proved" && (
        <p className="rv-check">
          <Icon name="check-circle" />
          <span>{t`Proved, checked by Lean ${lean}`}</span>
        </p>
      )}
      {warnings.map((words) => (
        <p className="rv-check is-warn" key={words}>
          <Icon name="alert" />
          <span>{words}</span>
        </p>
      ))}
      <div className="ms-pair">
        <Pair equation={now} states={states} terms={terms} />
      </div>
      <p className="meta">
        <Trans>
          {by} said on {day} that they state the same.
        </Trans>
      </p>
      <div className="det-actions">
        {state !== "lost" && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => host.openAt(tie.path, tie.theoremLine ?? 1)}
          >
            <Trans>Open the theorem</Trans>
          </button>
        )}
        {(state === "other" || (changed && state === "proved")) && (
          <button className="btn btn-sm btn-ghost" type="button" onClick={onCompare}>
            <Trans>Compare them again…</Trans>
          </button>
        )}
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          onClick={() =>
            host.request("proofs.untie", { path, label }).then(onUntied, (error: unknown) => {
              setFailure(messageOf(error));
            })
          }
        >
          <Trans>Untie them</Trans>
        </button>
      </div>
      {failure !== undefined && <p role="alert">{failure}</p>}
    </>
  );
}

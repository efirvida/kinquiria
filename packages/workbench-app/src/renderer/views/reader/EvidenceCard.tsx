import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { excerpt } from "../../pdf/anchor";
import { ofProject } from "../../ui/of-project";
import type { Under } from "./Beside";
import { Card } from "./NoteCard";

/** That passage for or against a claim (reader.html #evidence). */
/** The claim that got evidence last, while the project is open. */
export const inHand = ofProject(new Map<"claim", string>());

export function EvidenceCard({
  note,
  quote,
  picture,
  under,
  place,
  onAdded,
  onNew,
  onClose,
}: {
  /** The note or the highlight that marks the passage: made now, when nothing marks it yet. */
  note(): Promise<string>;
  quote: string | undefined;
  /** The figure that is the evidence, in place of a quote. */
  picture: ReactNode;
  under: Under;
  place: string;
  onAdded(claim: string): void;
  /** The claim is not written yet. */
  onNew(): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useId();
  const claims = useRequest("ledger.claims", {});
  const rows = claims.data?.claims ?? [];
  const [chosen, setChosen] = useState<string>();
  // The claim one is on: the last that got evidence here, or else the newest. The rest of the list is one press away.
  const last = rows.find(({ id }) => id === inHand.get("claim")) ?? rows.at(-1);
  const claim = chosen ?? last?.id;
  const [relation, setRelation] = useState<"supports" | "refutes" | "mentions">();
  const bears = useRef<HTMLFieldSetElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const add = async () => {
    if (claim === undefined) return onNew();
    // How it bears on the claim is the person's to say: it is asked, not assumed.
    if (relation === undefined) return bears.current?.querySelector("input")?.focus();
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("ledger.claim.evidence", {
        id: claim,
        evidence: { note: await note(), relation },
      });
      onAdded(claim);
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };
  const bearings = [
    ["supports", t`Supports it`],
    ["refutes", t`Is against it`],
    ["mentions", t`Mentions it`],
  ] as const;
  return (
    <Card
      under={under}
      label={t`Use as evidence`}
      icon="target"
      title={t`Use as evidence`}
      place={place}
      error={failure ?? claims.error}
      onClose={onClose}
    >
      {picture}
      {quote !== undefined && <blockquote className="quote">{excerpt(quote, 160)}</blockquote>}
      <div className="dialog-field">
        <label className="field-label" htmlFor={field}>{t`Claim`}</label>
        <select
          className="select"
          id={field}
          data-autofocus
          value={claim ?? "new"}
          onChange={(event) =>
            event.target.value === "new" ? onNew() : setChosen(event.target.value)
          }
        >
          {rows.map(({ id, text }) => (
            <option key={id} value={id}>{`${id} · ${excerpt(text, 60)}`}</option>
          ))}
          <option value="new">{t`New claim from this passage…`}</option>
        </select>
      </div>
      <fieldset className="rd-rel" ref={bears}>
        <legend className="field-label">{t`This passage`}</legend>
        <div className="rd-rel-group">
          {bearings.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="ev-rel"
                required
                checked={relation === value}
                onChange={() => setRelation(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="dialog-actions">
        <button className="btn btn-sm" type="button" onClick={onClose}>
          {t`Cancel`}
        </button>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={busy || claims.data === undefined}
          onClick={() => void add()}
        >
          {t`Add evidence`}
        </button>
      </div>
    </Card>
  );
}

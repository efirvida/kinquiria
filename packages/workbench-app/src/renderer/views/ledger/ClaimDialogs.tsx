import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { DIMENSIONS, type Dimension } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import {
  type ClaimDetail,
  type ClaimRow,
  RELATIONS,
  type Relation,
  type SourceRecord,
} from "./ledger-model";
import { type EvidenceKind, PickEvidence, type Picked } from "./PickEvidence";
import { useRelationNames } from "./useRelationNames";

/** Evidence in the window of a claim: what it has (`id`), or what the person adds now (`key`). */
type Line = { readonly place: string; readonly relation: Relation } & (
  | { readonly id: string }
  | Picked
);

/** A new claim, or the sentence, the limits and the evidence of one that exists. */
export function EditClaim({
  claim,
  onDone,
  onCancel,
}: {
  claim?: ClaimDetail | undefined;
  onDone(id: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [text, setText] = useState(claim?.text ?? "");
  const [scope, setScope] = useState(claim?.scope ?? "");
  const names = useRelationNames();
  const [lines, setLines] = useState<readonly Line[]>(
    () =>
      claim?.evidence.map(({ id, relation, target, page }): Line => {
        const name = target.title ?? target.id;
        const place =
          target.kind === "artifact"
            ? [t`Your result: ${name}`, target.from].filter(Boolean).join(", ")
            : page === undefined
              ? name
              : t`${name}, page ${page}`;
        return { id, relation: relation as Relation, place };
      }) ?? [],
  );
  const [picking, setPicking] = useState<EvidenceKind>();
  const added = lines.flatMap((line) => ("key" in line ? [line] : []));
  const box = useRef<HTMLTextAreaElement>(null);
  const next = claim?.status === "promoted" ? claim.revision + 1 : undefined;
  return (
    <>
      <Asking
        title={claim === undefined ? t`New claim` : t`Edit ${claim.id}`}
        note={
          next === undefined
            ? t`One sentence that evidence can support or contradict.`
            : t`This makes version ${next}. The checks have to be done again.`
        }
        go={next === undefined ? t`Save as a draft` : t`Save version ${next}`}
        onCancel={onCancel}
        onGo={async () => {
          if (text.trim() === "") {
            box.current?.focus();
            return;
          }
          const saved = await bridge.request("ledger.claim.save", {
            ...(claim === undefined ? {} : { id: claim.id }),
            text,
            ...(scope.trim() === "" ? {} : { scope }),
            evidence: added.map(({ kind, key, relation }) =>
              kind === "result" ? { result: key, relation } : { note: key, relation },
            ),
            without: (claim?.evidence ?? [])
              .map(({ id }) => id)
              .filter((id) => !lines.some((line) => "id" in line && line.id === id)),
          });
          onDone(saved.id);
        }}
      >
        <div className="dialog-field">
          <label className="field-label" htmlFor="e-text">
            {t`What do you claim?`}
          </label>
          <textarea
            className="textarea"
            id="e-text"
            rows={3}
            ref={box}
            data-autofocus
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div className="dialog-field">
          <label className="field-label" htmlFor="e-scope">
            {t`Applies to`}
          </label>
          <input
            className="input"
            id="e-scope"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
          />
          <p className="field-help">
            {t`The materials, specimens and conditions it is true for. Evidence is judged against this.`}
          </p>
        </div>
        <div className="dialog-field">
          <span className="field-label">{t`Evidence`}</span>
          {lines.length > 0 && (
            <ul className="dialog-list" id="e-ev">
              {lines.map((line) => (
                <li key={"id" in line ? line.id : line.key}>
                  <span className="grow">{line.place}</span>
                  {"key" in line ? (
                    <select
                      className="select"
                      aria-label={t`How it bears on the claim`}
                      value={line.relation}
                      onChange={(event) =>
                        setLines(
                          lines.map((one) =>
                            one === line
                              ? { ...one, relation: event.target.value as Relation }
                              : one,
                          ),
                        )
                      }
                    >
                      {RELATIONS.map((relation) => (
                        <option key={relation} value={relation}>
                          {names[relation]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="meta">{names[line.relation]}</span>
                  )}
                  {("key" in line || next === undefined) && (
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      type="button"
                      aria-label={t`Remove ${line.place}`}
                      title={t`Remove`}
                      onClick={() => setLines(lines.filter((one) => one !== line))}
                    >
                      <Icon name="x" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="card-actions">
            <button className="btn btn-sm" type="button" onClick={() => setPicking("passage")}>
              <Icon name="quote" />
              {t`From a passage…`}
            </button>
            <button className="btn btn-sm" type="button" onClick={() => setPicking("note")}>
              <Icon name="pencil" />
              {t`From a note…`}
            </button>
            <button className="btn btn-sm" type="button" onClick={() => setPicking("result")}>
              <Icon name="image" />
              {t`From a result…`}
            </button>
          </div>
        </div>
      </Asking>
      {picking !== undefined && (
        <PickEvidence
          kind={picking}
          taken={added.map(({ key }) => key)}
          onPick={(picked) => setLines([...lines, { ...picked, relation: "supports" }])}
          onClose={() => setPicking(undefined)}
        />
      )}
    </>
  );
}

/** The check a person made themselves. */
export function RecordCheck({
  id,
  onDone,
  onCancel,
}: {
  id: string;
  onDone(): void;
  onCancel(): void;
}) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const [dimension, setDimension] = useState<Dimension>(DIMENSIONS[0].id);
  const [outcome, setOutcome] = useState<"pass" | "inconclusive" | "fail">("pass");
  const [reason, setReason] = useState("");
  const [limitation, setLimitation] = useState("");
  const outcomes = [
    ["pass", t`It passes`],
    ["inconclusive", t`Inconclusive`],
    ["fail", t`It fails`],
  ] as const;
  return (
    <Asking
      title={t`Record a check`}
      go={t`Record`}
      onCancel={onCancel}
      onGo={async () => {
        await bridge.request("ledger.claim.check", { id, dimension, outcome, reason, limitation });
        onDone();
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="c-dim">
          {t`What did you check?`}
        </label>
        <select
          className="select"
          id="c-dim"
          data-autofocus
          value={dimension}
          onChange={(event) =>
            setDimension(
              DIMENSIONS.find((one) => one.id === event.target.value)?.id ?? DIMENSIONS[0].id,
            )
          }
        >
          {DIMENSIONS.map((one) => (
            <option key={one.id} value={one.id}>
              {i18n._(one.name)}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="lg-outs">
        <legend className="field-label">{t`What did you find?`}</legend>
        {outcomes.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="outcome"
              value={value}
              checked={outcome === value}
              onChange={() => setOutcome(value)}
            />{" "}
            {label}
          </label>
        ))}
      </fieldset>
      <div className="dialog-field">
        <label className="field-label" htmlFor="c-why">
          {t`Why`}
        </label>
        <textarea
          className="textarea"
          id="c-why"
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor="c-lim">
          {t`What it does not cover (optional)`}
        </label>
        <input
          className="input"
          id="c-lim"
          value={limitation}
          onChange={(event) => setLimitation(event.target.value)}
        />
      </div>
    </Asking>
  );
}

/** Saying that a source was retracted, over the claims that rest on it. */
export function RetractSource({
  source,
  claims,
  onDone,
  onCancel,
}: {
  source: SourceRecord;
  claims: readonly ClaimRow[];
  onDone(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [reason, setReason] = useState("");
  const box = useRef<HTMLInputElement>(null);
  return (
    <Asking
      title={t`Mark ${source.name} as retracted?`}
      note={t`These claims rest on it. They stay, and each one says so until you replace the evidence.`}
      go={t`Mark as retracted`}
      danger
      onCancel={onCancel}
      onGo={async () => {
        if (reason.trim() === "") {
          box.current?.focus();
          return;
        }
        await bridge.request("ledger.source.retract", { ref: source.ref, reason: reason.trim() });
        onDone();
      }}
    >
      <ul className="dialog-list">
        {source.claims.map((id) => (
          <li key={id}>
            <span className="mono">{id}</span>
            <span>{claims.find((claim) => claim.id === id)?.text}</span>
          </li>
        ))}
      </ul>
      <div className="dialog-field">
        <label className="field-label" htmlFor="r-why">
          {t`Reason`}
        </label>
        <input
          className="input"
          id="r-why"
          ref={box}
          data-autofocus
          placeholder={t`Retraction notice, DOI or your own reason`}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
    </Asking>
  );
}

/** A name for what the list shows now. */
export function SaveView({
  suggested,
  onSave,
  onCancel,
}: {
  suggested: string;
  onSave(name: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(suggested);
  const box = useRef<HTMLInputElement>(null);
  return (
    <Asking
      title={t`Save this view`}
      go={t`Save`}
      onCancel={onCancel}
      onGo={async () => {
        if (name.trim() === "") box.current?.focus();
        else onSave(name.trim());
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="s-name">
          {t`Name`}
        </label>
        <input
          className="input"
          id="s-name"
          ref={box}
          data-autofocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
    </Asking>
  );
}

import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { DIMENSIONS, type Dimension } from "../../ui/claim-words";
import { added, EvidenceField, type Line } from "./EvidenceField";
import {
  type ClaimDetail,
  type ClaimRow,
  RELATIONS,
  type Relation,
  type SourceRecord,
} from "./ledger-model";
import { expectationsFor, type Plan } from "./study-plan-model";
import { useRelationNames } from "./useRelationNames";

/** A new claim, or the sentence, the limits and the evidence of one that exists. */
export function EditClaim({
  claim,
  plan,
  onDone,
  onCancel,
}: {
  claim?: ClaimDetail | undefined;
  plan: Plan | undefined;
  onDone(id: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [text, setText] = useState(claim?.text ?? "");
  const [scope, setScope] = useState(claim?.scope ?? "");
  const [falseIf, setFalseIf] = useState(claim?.falseIf ?? "");
  const said = claim?.plan?.is === "found" ? "found" : (claim?.plan?.expectation ?? "");
  const [planned, setPlanned] = useState(said);
  const expectations = expectationsFor(plan, claim?.plan);
  const names = useRelationNames();
  const [lines, setLines] = useState<readonly Line<Relation>[]>(
    () =>
      claim?.evidence.map(({ id, relation, target, page }): Line<Relation> => {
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
  const box = useRef<HTMLTextAreaElement>(null);
  const next = claim?.status === "promoted" ? claim.revision + 1 : undefined;
  return (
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
          ...(falseIf.trim() === "" ? {} : { falseIf }),
          ...(planned === said ? {} : { plan: planned }),
          evidence: added(lines).flatMap(({ kind, key, relation }) =>
            relation === undefined
              ? []
              : [kind === "result" ? { result: key, relation } : { note: key, relation }],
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
        <label className="field-label" htmlFor="e-false">
          {t`What would show that it is false? (optional)`}
        </label>
        <input
          className="input"
          id="e-false"
          value={falseIf}
          onChange={(event) => setFalseIf(event.target.value)}
        />
      </div>
      {plan !== undefined && plan.versions.length > 0 && (
        <div className="dialog-field">
          <label className="field-label" htmlFor="e-plan">
            {t`Was it in the plan of the study?`}
          </label>
          <select
            className="select"
            id="e-plan"
            value={planned}
            onChange={(event) => setPlanned(event.target.value)}
          >
            <option value="">{t`Not said`}</option>
            <option value="found">{t`No, it was found on the way`}</option>
            {expectations.length > 0 && (
              <optgroup label={t`Yes, it answers`}>
                {expectations.map(({ id, text }) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      )}
      <EvidenceField
        label={t`Evidence`}
        bears={t`How it bears on the claim`}
        relations={RELATIONS}
        names={names}
        kinds={["passage", "note", "result"]}
        lines={lines}
        fixed={next !== undefined}
        onLines={setLines}
      />
    </Asking>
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
  const [outcome, setOutcome] = useState<"pass" | "inconclusive" | "fail">();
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
        if (outcome === undefined) return;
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
              required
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

/** Where the person looked for what is against the claim: "nothing against" says little when nobody looked. */
export function RecordSearch({
  id,
  onDone,
  onCancel,
}: {
  id: string;
  onDone(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [where, setWhere] = useState("");
  return (
    <Asking
      title={t`Record a search against it`}
      note={t`What you find goes in as evidence. This says that you looked, and where.`}
      go={t`Record`}
      onCancel={onCancel}
      onGo={async () => {
        await bridge.request("ledger.claim.searched", { id, where });
        onDone();
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="l-where">
          {t`Where did you look?`}
        </label>
        <input
          className="input"
          id="l-where"
          required
          maxLength={2000}
          data-autofocus
          placeholder={t`OpenAlex, 84 works, or the papers of my library`}
          value={where}
          onChange={(event) => setWhere(event.target.value)}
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

import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { SetDialog } from "./page";
import { levels, type Provider } from "./shared";

export type Routing = Methods["routing.get"]["result"];
export type WorkRow = Routing["rows"][number];
export type Kind = WorkRow["kind"];
export type Model = NonNullable<WorkRow["model"]["value"]>;
export type Level = (typeof levels)[number];
export interface Choice extends Model {
  readonly label: string;
}

/** What the agent hands on (ADR-0078): its name, the name inside a sentence, and what it does. */
export const KINDS = {
  searching: [msg`Searching`, msg`searching`, msg`Finds sources; changes nothing`],
  reading: [
    msg({ message: "Reading", context: "kind of work" }),
    msg`reading`,
    msg`Takes data out of papers and files; runs nothing`,
  ],
  analysis: [msg`Analysis`, msg`analysis`, msg`Writes and runs calculations and scripts`],
  writing: [msg`Writing`, msg`writing`, msg`Drafts and rewrites text`],
  reviewing: [
    msg`Reviewing`,
    msg`reviewing`,
    msg`Reads claims, data or a manuscript as a specialist`,
  ],
  judging: [msg`Judging`, msg`judging`, msg`Weighs what the reviewers still dispute`],
} as const;
/** What each task needs (ADR-0100): the models for what is easy and for what is not. */
export const DIFFICULTIES = {
  light: [
    msg`Model for light tasks`,
    msg`To find, copy, count or list. A small model spends much less here.`,
  ],
  hard: [
    msg`Model for hard tasks`,
    msg`Sources that disagree, methods, causes. The one that reasons best.`,
  ],
} as const;
export const LEVELS = {
  off: msg`Off`,
  minimal: msg`Minimal`,
  low: msg`Low`,
  medium: msg`Medium`,
  high: msg`High`,
  xhigh: msg`Extra high`,
  max: msg`Maximum`,
} as const;
const PLACES = [msg`First`, msg`Second`, msg`Third`, msg`Fourth`, msg`Fifth`] as const;

export const keyOf = (model: Model | null | undefined) =>
  model ? JSON.stringify([model.provider, model.id]) : "";

/** The models of the connected providers; with several providers each says whose it is. */
export function choicesOf(providers: readonly Provider[]): readonly Choice[] {
  const connected = providers.filter(({ status }) => status === "Connected");
  return connected.flatMap((provider) =>
    provider.models.map(({ id, name, family }) => ({
      provider: provider.id,
      id,
      family,
      label: connected.length > 1 ? `${name} (${provider.name})` : name,
    })),
  );
}

export function ModelSelect({
  value,
  choices,
  empty,
  onChoose,
  ...attributes
}: {
  value: Model | null;
  choices: readonly Choice[];
  /** What having chosen no model is called. */
  empty: string;
  id?: string;
  "aria-label"?: string;
  disabled?: boolean;
  "data-autofocus"?: "";
  onChoose(model: Model | null): void;
}) {
  const { t } = useLingui();
  const listed = choices.some((one) => keyOf(one) === keyOf(value));
  return (
    <select
      className="select"
      {...attributes}
      value={keyOf(value)}
      onChange={({ target }) => {
        const found = choices.find((one) => keyOf(one) === target.value);
        onChoose(
          found === undefined
            ? null
            : { provider: found.provider, id: found.id, family: found.family },
        );
      }}
    >
      <option value="">{empty}</option>
      {value !== null && !listed && (
        <option value={keyOf(value)}>{t`${value.id} (not available now)`}</option>
      )}
      {choices.map((one) => (
        <option key={keyOf(one)} value={keyOf(one)}>
          {one.label}
        </option>
      ))}
    </select>
  );
}

export function LevelSelect({
  value,
  ceiling,
  same = false,
  onChoose,
  ...attributes
}: {
  value: Level | null;
  /** Nothing goes above the highest level, so what is above it is not offered. */
  ceiling: Level;
  /** The kinds of work can leave it to what each task needs. */
  same?: boolean;
  id?: string;
  "aria-label"?: string;
  disabled?: boolean;
  onChoose(value: Level | null): void;
}) {
  const { t } = useLingui();
  return (
    <select
      className="select"
      {...attributes}
      value={value ?? ""}
      onChange={({ target }) => onChoose(levels.find((one) => one === target.value) ?? null)}
    >
      {same && <option value="">{t`As each task needs`}</option>}
      {levels.slice(0, levels.indexOf(ceiling) + 1).map((level) => (
        <option key={level} value={level}>
          {t(LEVELS[level])}
        </option>
      ))}
    </select>
  );
}

/** The models that review, each on its own; the one that judges. */
export function SeveralDialog({
  row,
  choices,
  onSave,
  onClose,
}: {
  row: WorkRow;
  choices: readonly Choice[];
  onSave(models: Model[]): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const kind = row.kind as "reviewing" | "judging";
  const [models, setModels] = useState<readonly (Model | null)[]>(row.models.value);
  // One model judges until an important result goes before a panel (ADR-0079).
  const places = kind === "judging" ? 1 : Math.max(3, row.models.value.length);
  const none = [t`Same as the agent`, t`None: a single reviewer`];
  const work = t(KINDS[kind][1]);
  return (
    <SetDialog id="dlg-reviewers" title={<Trans>Models for {work}</Trans>} onClose={onClose}>
      {PLACES.slice(0, places).map((place, at) => (
        <div key={place.id}>
          <label className="field-label" htmlFor={`rv${at + 1}`}>
            {t(place)}
          </label>
          <ModelSelect
            id={`rv${at + 1}`}
            {...(at === 0 ? { "data-autofocus": "" as const } : {})}
            value={models[at] ?? null}
            choices={choices}
            empty={none[at] ?? t`None`}
            onChoose={(model) =>
              setModels(
                Array.from({ length: places }, (_, one) =>
                  one === at ? model : (models[one] ?? null),
                ),
              )
            }
          />
        </div>
      ))}
      {kind === "reviewing" && (
        <p className="meta result-line">
          <Trans>
            They work without seeing each other. Models from different families make different
            mistakes; each one adds time and cost.
          </Trans>
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => {
            const kept = models.slice(0, places).filter((one) => one !== null);
            onSave([...new Map(kept.map((one) => [keyOf(one), one])).values()]);
            onClose();
          }}
        >
          <Trans>Save</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

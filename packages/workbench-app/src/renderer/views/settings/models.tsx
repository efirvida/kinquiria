import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useState } from "react";
import { sayPlain } from "../../bridge/refusal";
import { dollars } from "../../ui/amounts";
import { Icon } from "../../ui/Icon";
import { SetDialog } from "./page";
import { levels, type Provider } from "./shared";

export type Routing = Methods["routing.get"]["result"];
export type WorkRow = Routing["rows"][number];
export type Kind = WorkRow["kind"];
export type Model = NonNullable<WorkRow["model"]["value"]>;
export type Level = (typeof levels)[number];
export interface Choice extends Model {
  /** The model, with whose it is when there are several providers. */
  readonly label: string;
  readonly name: string;
  readonly of: Provider;
  readonly price: Provider["models"][number]["price"];
}

/** What the agent hands on (ADR-0078): its name, the name inside a sentence, and what it does. */
export const KINDS = {
  any: [msg`Any work`, msg`any work`, msg`For the kinds below that say “As any work”`],
  searching: [msg`Searching`, msg`searching`, msg`Finds sources; changes nothing`],
  reading: [
    msg({ message: "Reading", context: "kind of work" }),
    msg`reading`,
    msg`Takes data out of papers and files; runs nothing`,
  ],
  analysis: [msg`Analysis`, msg`analysis`, msg`Writes and runs code, calculations and scripts`],
  writing: [msg`Writing`, msg`writing`, msg`Drafts and rewrites text`],
  reviewing: [
    msg`Reviewing`,
    msg`reviewing`,
    msg`Reads claims, data or a manuscript as a specialist`,
  ],
  judging: [msg`Judging`, msg`judging`, msg`Weighs what the reviewers still dispute`],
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

export const keyOf = (model: Model | null | undefined) =>
  model ? JSON.stringify([model.provider, model.id]) : "";

/** The models of the connected providers; with several providers each says whose it is. */
export function choicesOf(providers: readonly Provider[]): readonly Choice[] {
  const connected = providers.filter(({ status }) => status === "Connected");
  return connected.flatMap((provider) =>
    provider.models.map(({ id, name, family, price }) => ({
      provider: provider.id,
      id,
      family,
      name,
      of: provider,
      price,
      label: connected.length > 1 ? `${name} (${sayPlain(provider.name)})` : name,
    })),
  );
}

const modelOf = ({ provider, id, family }: Model): Model => ({ provider, id, family });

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
        onChoose(found === undefined ? null : modelOf(found));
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

/** At most so many review the same thing. */
const MOST_REVIEWERS = 5;

/** The models that one kind of work may use, from those of the connected providers (settings-models.html). */
export function ModelsDialog({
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
  const { t, i18n } = useLingui();
  const kind = row.kind as keyof typeof KINDS;
  const [models, setModels] = useState<readonly Model[]>(row.models.value);
  const [query, setQuery] = useState("");
  const work = t(KINDS[kind][1]);
  const single = kind === "judging";
  const marked = new Set(models.map(keyOf));
  const full = kind === "reviewing" && models.length >= MOST_REVIEWERS;
  const providers = [...new Set(choices.map((one) => one.of))];
  const matches = (words: string) => words.toLowerCase().includes(query.trim().toLowerCase());
  const line = (model: Model, name: string, price?: Choice["price"]) => {
    const key = keyOf(model);
    const on = marked.has(key);
    const [read, written] = [price?.input ?? 0, price?.output ?? 0].map((cost) =>
      dollars(cost, i18n.locale, true),
    );
    return (
      <li key={key}>
        <label className="check-line">
          <input
            type={single ? "radio" : "checkbox"}
            name="pick"
            checked={on}
            disabled={full && !on}
            onChange={() =>
              setModels(
                single
                  ? [model]
                  : on
                    ? models.filter((one) => keyOf(one) !== key)
                    : [...models, model],
              )
            }
          />
          <span className="grow">{name}</span>
          <span className="meta">
            {price !== undefined && price.input + price.output > 0 && t`${read} in, ${written} out`}
          </span>
        </label>
      </li>
    );
  };
  // What was marked and no provider offers now can still be taken out.
  const gone = row.models.value.filter(
    (model) => !choices.some((one) => keyOf(one) === keyOf(model)),
  );
  return (
    <SetDialog id="dlg-models" title={<Trans>Models for {work}</Trans>} onClose={onClose}>
      <p className="dlg-text">
        {single ? (
          <Trans>The one that weighs what the reviewers still dispute.</Trans>
        ) : kind === "reviewing" ? (
          <Trans>
            Each one you mark reviews by itself, without seeing the others. Different families make
            different mistakes; each one adds time and cost. Up to five; with none marked, it is the
            model of the agent.
          </Trans>
        ) : kind === "any" ? (
          <Trans>
            The agent takes one of those you mark, by how hard each task is. With none marked, it is
            the model of the agent.
          </Trans>
        ) : (
          <Trans>
            The agent takes one of those you mark, by how hard each task is. With none marked, it is
            as any work.
          </Trans>
        )}
      </p>
      <div className="field result-line">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          aria-label={t`Search the models`}
          placeholder={t`Search`}
          autoComplete="off"
          data-autofocus=""
          value={query}
          onChange={({ target }) => setQuery(target.value)}
        />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's list is a group named by the title of the dialog */}
      <div className="models-list" role="group" aria-labelledby="dlg-models-t">
        {single && (
          <ul>
            <li>
              <label className="check-line">
                <input
                  type="radio"
                  name="pick"
                  checked={models.length === 0}
                  onChange={() => setModels([])}
                />
                <span className="grow">
                  <Trans>Same as the agent</Trans>
                </span>
              </label>
            </li>
          </ul>
        )}
        {gone.length > 0 && (
          <ul>{gone.map((model) => line(model, t`${model.id} (not available now)`))}</ul>
        )}
        {providers.map((provider) => {
          const found = choices.filter(
            (one) => one.of === provider && matches(`${one.name} ${sayPlain(provider.name)}`),
          );
          const id = `pg-${provider.id}`;
          return (
            found.length > 0 && (
              <Fragment key={provider.id}>
                <div className="models-of">
                  <h3 id={id}>{sayPlain(provider.name)}</h3>
                  {provider.authMethod === "subscription" && (
                    <span className="meta">
                      <Trans>your subscription</Trans>
                    </span>
                  )}
                  {provider.authMethod === "local" && (
                    <span className="meta">
                      <Trans>on this computer</Trans>
                    </span>
                  )}
                </div>
                <ul aria-labelledby={id}>
                  {found.map((one) => line(modelOf(one), one.name, one.price))}
                </ul>
              </Fragment>
            )
          );
        })}
      </div>
      {choices.some(({ price }) => price !== undefined && price.input + price.output > 0) && (
        <p className="meta result-line">
          <Trans>List prices for a million tokens.</Trans>
        </p>
      )}
      {kind === "reviewing" &&
        models.length > 1 &&
        new Set(models.map(({ family }) => family)).size === 1 && (
          <p className="warn-line result-line" role="status">
            <Icon name="alert" />
            <span>
              <Trans>They are from the same family and may miss the same things.</Trans>
            </span>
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
            onSave([...models]);
            onClose();
          }}
        >
          <Trans>Save</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { listOf } from "../../i18n/list";
import { resultsHref } from "../../route";
import { useHasModel } from "../../ui/AgentModel";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { providerName } from "../library/types";
import {
  type Criterion,
  EMPTY_PROTOCOL,
  type Field,
  type Protocol,
  type Review,
  tidy,
  withCriterion,
  withField,
  withPart,
} from "./systematic-model";

type Searched = {
  readonly status: "ok" | "offline";
  readonly found: number;
  readonly added: number;
};

function useReaders(): Record<Protocol["readers"] | "two", string> {
  const { t } = useLingui();
  return {
    one: t`You decide alone`,
    agent: t`You decide, and the agent is the second reader`,
    two: t`Two people decide`,
  };
}

/** Nothing measures the agent on a question yet: it is said, never guessed (ADR-0019). */
function NotMeasured() {
  return (
    <p className="meta">
      <Trans>
        Its accuracy on this kind of question is <b>not measured</b>. It only suggests; the report
        says how often you changed it.
      </Trans>
    </p>
  );
}

function Lines({ rows }: { rows: readonly Criterion[] }) {
  return (
    <ul className="rv-list">
      {rows.map(({ id, text }) => (
        <li key={id}>
          <span>{id}</span>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

/** What a value is, and what its protocol says of it: "Number. Lowest over highest load". */
function useFieldWords() {
  const { t } = useLingui();
  return ({ kind, definition, choices }: Field): string =>
    [
      kind === "text"
        ? t`Text`
        : kind === "number"
          ? t`Number`
          : listOf(choices ?? [], "disjunction"),
      ...(definition === undefined || definition === "" ? [] : [definition]),
    ].join(". ");
}

function Fields({ rows }: { rows: readonly Field[] }) {
  const words = useFieldWords();
  return (
    <ul className="rv-list is-fields">
      {rows.map((field) => (
        <li key={field.id}>
          <span>{field.name}</span>
          <span>{words(field)}</span>
        </li>
      ))}
    </ul>
  );
}

type Change = (id: string, change: object | undefined) => void;

function RemovePart({ name, onRemove }: { name: string; onRemove(): void }) {
  const { t } = useLingui();
  return (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-label={t`Remove ${name}`}
      title={t`Remove`}
      onClick={onRemove}
    >
      <Icon name="x" />
    </button>
  );
}

/** The reasons of a kind, each with its words to change and the way to take it out. */
function LinesForm({ rows, onChange }: { rows: readonly Criterion[]; onChange: Change }) {
  return (
    <ul className="rv-list is-edit">
      {rows.map(({ id, text }) => (
        <li key={id}>
          <span>{id}</span>
          <input
            className="input"
            aria-label={id}
            value={text}
            onChange={(event) => onChange(id, { text: event.target.value })}
          />
          <RemovePart name={id} onRemove={() => onChange(id, undefined)} />
        </li>
      ))}
    </ul>
  );
}

function FieldForm({ field, onChange }: { field: Field; onChange: Change }) {
  const { t } = useLingui();
  const { id, name, kind, definition } = field;
  const [answers, setAnswers] = useState((field.choices ?? []).join("; "));
  return (
    <li>
      <input
        className="input"
        aria-label={t`Name of the value`}
        value={name}
        onChange={(event) => onChange(id, { name: event.target.value })}
      />
      <select
        className="select"
        aria-label={t`What ${name} is`}
        value={kind}
        onChange={(event) => onChange(id, { kind: event.target.value })}
      >
        <option value="text">{t`Text`}</option>
        <option value="number">{t`Number`}</option>
        <option value="choice">{t`One of several`}</option>
      </select>
      <RemovePart name={name} onRemove={() => onChange(id, undefined)} />
      <input
        className="input"
        aria-label={t`What ${name} means`}
        placeholder={t`What it means, for whoever reads the works`}
        value={definition ?? ""}
        onChange={(event) => onChange(id, { definition: event.target.value })}
      />
      {kind === "choice" && (
        <input
          className="input"
          aria-label={t`Answers of ${name}`}
          placeholder={t`Its answers, with ; between them`}
          value={answers}
          onChange={(event) => {
            setAnswers(event.target.value);
            const choices = event.target.value.split(";").map((one) => one.trim());
            onChange(id, { choices: choices.filter((one) => one !== "") });
          }}
        />
      )}
    </li>
  );
}

/** One more line of a list of the protocol: its words, and Add. */
function Another({
  label,
  value,
  onChange,
  onAdd,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  onAdd(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="rv-add">
      <input
        className="input"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          onAdd();
        }}
      />
      <button className="btn btn-sm" type="button" onClick={onAdd}>
        {t`Add`}
      </button>
    </div>
  );
}

/** Where the review searches, as a sentence, with the way to its results in Discover. */
function SearchLine({ review }: { review: Review }) {
  const { t } = useLingui();
  const { query, providers, yearFrom, yearTo } = review.protocol.search;
  const sources = listOf(providers.map(providerName));
  return (
    <p>
      {t`${sources}: ${query}.`}
      {yearFrom !== undefined && ` ${t`From ${yearFrom}.`}`}
      {yearTo !== undefined && ` ${t`Until ${yearTo}.`}`}
      {review.run !== undefined && (
        <>
          {" "}
          <a href={resultsHref({ kind: "run", id: review.run })}>{t`Open the search`}</a>
        </>
      )}
    </p>
  );
}

/** The protocol as a form: a first one (reviews.html#new), or a change that makes a new version (#edit-protocol). */
function ProtocolForm({
  review,
  onCreated,
  onSaved,
  onCancel,
}: {
  /** None: the review is being made. */
  review: Review | undefined;
  onCreated(id: string, search: Searched, searched: boolean): void;
  onSaved(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const readers = useReaders();
  const fresh = review === undefined;
  const sources = useRequest("discover.providers", fresh ? {} : null).data?.providers.filter(
    ({ keyState }) => keyState !== "missing",
  );
  const [name, setName] = useState("");
  const [written, setDraft] = useState<Protocol>(review?.protocol ?? EMPTY_PROTOCOL);
  // With no model there is no second reader to choose; a protocol that already has one goes on saying so.
  const reads = useHasModel() || review?.protocol.readers === "agent";
  const draft: Protocol = reads ? written : { ...written, readers: "one" };
  // Until the person chooses: the first source, as the mockup draws it.
  const [chosen, setChosen] = useState<readonly string[]>();
  const [more, setMore] = useState({ include: "", exclude: "", field: "" });
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLTextAreaElement>(null);
  const words = useRef<HTMLInputElement>(null);
  const providers = chosen ?? sources?.slice(0, 1).map(({ id }) => id) ?? [];
  const taken = review?.ids;
  const change: Change = (id, to) => setDraft((now) => withPart(now, id, to));
  const add = (kind: "include" | "exclude") => {
    setDraft((now) => withCriterion(now, kind, more[kind], taken));
    setMore((now) => ({ ...now, [kind]: "" }));
  };
  const addField = () => {
    setDraft((now) => withField(now, more.field, taken));
    setMore((now) => ({ ...now, field: "" }));
  };
  const save = async () => {
    const missing: RefObject<HTMLElement | null> | undefined =
      fresh && name.trim() === ""
        ? title
        : draft.question.trim() === ""
          ? question
          : fresh && draft.search.query.trim() === ""
            ? words
            : undefined;
    if (missing !== undefined) return missing.current?.focus();
    // What was written and not added yet is part of what is saved.
    const reasons = (["include", "exclude"] as const).reduce(
      (now, kind) => withCriterion(now, kind, more[kind], taken),
      draft,
    );
    const whole = tidy(withField(reasons, more.field, taken));
    setBusy(true);
    setFailure(undefined);
    try {
      if (review === undefined) {
        const protocol = { ...whole, search: { ...whole.search, providers: [...providers] } };
        const { id, search } = await bridge.request("systematic.create", {
          name: name.trim(),
          protocol,
        });
        onCreated(id, search, providers.length > 0);
      } else {
        await bridge.request("systematic.protocol.save", { id: review.id, protocol: whole });
        onSaved();
      }
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };
  const version = review?.version ?? 0;
  const next = version + 1;
  const kept = review?.versions.find((one) => one.version === version)?.decisions ?? 0;
  const include = draft.criteria.filter(({ kind }) => kind === "include");
  const exclude = draft.criteria.filter(({ kind }) => kind === "exclude");
  return (
    <div className="rv-protocol">
      {fresh ? (
        <section>
          <h2>
            <label htmlFor="rv-title">{t`Name`}</label>
          </h2>
          <input
            className="input"
            id="rv-title"
            ref={title}
            placeholder={t`For example: Cohesive zones in fatigue of bonded joints`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </section>
      ) : (
        <p className="lb-warn">
          <Icon name="info" />
          {t`Saving makes version ${next}.`}{" "}
          {plural(kept, {
            one: `The # decision stays with version ${version}, and you choose which to look at again.`,
            other: `The # decisions stay with version ${version}, and you choose which to look at again.`,
          })}
        </p>
      )}
      <section>
        <h2>
          <label htmlFor="rv-question">{t`Question`}</label>
        </h2>
        <textarea
          className="textarea"
          id="rv-question"
          rows={2}
          ref={question}
          placeholder={t`What do you want to know?`}
          value={draft.question}
          onChange={(event) => setDraft({ ...draft, question: event.target.value })}
        />
      </section>
      <section>
        <h2>{t`Include when`}</h2>
        <LinesForm rows={include} onChange={change} />
        <Another
          label={t`Another reason to include`}
          value={more.include}
          onChange={(value) => setMore({ ...more, include: value })}
          onAdd={() => add("include")}
        />
      </section>
      <section>
        <h2>{t`Exclude when`}</h2>
        <LinesForm rows={exclude} onChange={change} />
        <Another
          label={t`Another reason to exclude`}
          value={more.exclude}
          onChange={(value) => setMore({ ...more, exclude: value })}
          onAdd={() => add("exclude")}
        />
      </section>
      <section>
        <h2>{t`Where to search`}</h2>
        {review === undefined ? (
          <>
            <p>
              {sources?.map(({ id, name: source }) => (
                <label className="lb-check" key={id}>
                  <input
                    type="checkbox"
                    checked={providers.includes(id)}
                    onChange={(event) =>
                      setChosen(
                        event.target.checked
                          ? [...providers, id]
                          : providers.filter((one) => one !== id),
                      )
                    }
                  />
                  {source}
                </label>
              ))}
            </p>
            <input
              className="input"
              ref={words}
              aria-label={t`Search words`}
              placeholder={t`Search words, as in Discover`}
              value={draft.search.query}
              onChange={(event) =>
                setDraft({ ...draft, search: { ...draft.search, query: event.target.value } })
              }
            />
          </>
        ) : (
          <SearchLine review={review} />
        )}
      </section>
      <section>
        <h2>{t`What to extract`}</h2>
        {draft.fields.length > 0 && (
          <ul className="rv-list is-fields is-edit">
            {draft.fields.map((field) => (
              <FieldForm key={field.id} field={field} onChange={change} />
            ))}
          </ul>
        )}
        <Another
          label={t`Another value to extract`}
          value={more.field}
          onChange={(value) => setMore({ ...more, field: value })}
          onAdd={addField}
        />
      </section>
      <section>
        <h2>{t`Who decides`}</h2>
        <select
          className="select"
          id="rv-readers"
          aria-label={t`Who decides`}
          value={draft.readers}
          onChange={(event) =>
            setDraft({ ...draft, readers: event.target.value as Protocol["readers"] })
          }
        >
          <option value="one">{readers.one}</option>
          {reads && <option value="agent">{readers.agent}</option>}
          <option value="two" disabled>
            {t`${readers.two} (needs a second person in the project)`}
          </option>
        </select>
        {reads && <NotMeasured />}
      </section>
      {failure !== undefined && <Failure>{failure}</Failure>}
      <div className="rv-acts">
        <button
          className="btn btn-primary"
          type="button"
          id="rv-save"
          disabled={busy}
          onClick={() => void save()}
        >
          {fresh ? t`Start the review` : t`Save as version ${next}`}
        </button>
        <button className="btn" type="button" id="rv-cancel" onClick={onCancel}>
          {t`Cancel`}
        </button>
      </div>
    </div>
  );
}

/** The protocol as it is read (reviews.html#protocol), with its versions. */
function ProtocolText({ review, onEdit }: { review: Review; onEdit(): void }) {
  const { t } = useLingui();
  const readers = useReaders();
  const { protocol, versions } = review;
  return (
    <div className="rv-protocol">
      <section>
        <h2>{t`Question`}</h2>
        <p>{protocol.question}</p>
      </section>
      <section>
        <h2>{t`Include when`}</h2>
        <Lines rows={protocol.criteria.filter(({ kind }) => kind === "include")} />
      </section>
      <section>
        <h2>{t`Exclude when`}</h2>
        <Lines rows={protocol.criteria.filter(({ kind }) => kind === "exclude")} />
      </section>
      <section>
        <h2>{t`Where to search`}</h2>
        <SearchLine review={review} />
      </section>
      <section>
        <h2>{t`What to extract`}</h2>
        <Fields rows={protocol.fields} />
      </section>
      <section>
        <h2>{t`Who decides`}</h2>
        <p>{readers[protocol.readers]}.</p>
        <NotMeasured />
      </section>
      <div className="rv-acts">
        <button className="btn" type="button" id="rv-edit" onClick={onEdit}>
          <Icon name="pencil" />
          {t`Change…`}
        </button>
      </div>
      <Fold label={t`Versions`} end={<span className="meta">{versions.length}</span>}>
        <ul className="rv-list is-fields">
          {versions.map(({ version, ts, by, you, decisions }) => {
            const date = isoDay(ts);
            return (
              <li key={version}>
                <span>{t`Version ${version}`}</span>
                <span>
                  {you ? t`${date}, by you.` : t`${date}, by ${by}.`}{" "}
                  {plural(decisions, { one: "# decision", other: "# decisions" })}
                </span>
              </li>
            );
          })}
        </ul>
      </Fold>
    </div>
  );
}

/** The protocol of a review: read as text, changed as a form (reviews.html#protocol, #edit-protocol, #new). */
export function ProtocolPart({
  active,
  review,
  mode,
  onEdit,
  onCreated,
  onSaved,
  onCancel,
}: {
  active: boolean;
  review: Review | undefined;
  mode: "read" | "edit" | "new";
  onEdit(): void;
  onCreated(id: string, search: Searched, searched: boolean): void;
  onSaved(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  let shown: ReactNode = null;
  if (active && mode === "new")
    shown = (
      <ProtocolForm
        key="new"
        review={undefined}
        onCreated={onCreated}
        onSaved={onSaved}
        onCancel={onCancel}
      />
    );
  else if (active && review !== undefined)
    shown =
      mode === "edit" ? (
        <ProtocolForm
          key={`${review.id} ${review.version}`}
          review={review}
          onCreated={onCreated}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      ) : (
        <ProtocolText review={review} onEdit={onEdit} />
      );
  return (
    <section
      className="rv-part rv-scroll"
      id="part-protocol"
      aria-label={t`Protocol`}
      hidden={!active}
    >
      {shown}
    </section>
  );
}

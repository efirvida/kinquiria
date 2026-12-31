import {
  CODE_LICENCES,
  CREDIT_ROLES,
  DATA_LICENCES,
  DEPOSIT_WAYS,
  isOrcid,
} from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { listOf } from "../../i18n/list";
import { goFile, HREF, mainManuscript } from "../../route";
import { copyText } from "../../ui/clipboard";
import { dayOf } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { ShowMore } from "../../ui/ShowMore";
import { when } from "../../ui/when";
import { AgentDock } from "./AgentDock";
import { type Read, type Save, withChange } from "./deposit-model";

type Part = Read["parts"][number];
type PartFile = Part["files"][number];
type Person = Read["people"][number];
type Lack = Read["lacks"][number];
type Statement = keyof Read["statements"];
/** What is typed: it is kept a moment after the last key. */
type Typed = Partial<Pick<Read, "title" | "description" | "place" | "reason">>;

const SAVE_MS = 600;
const MOST_ROWS = 100;
const MOST_LACKS = 8;

const PARTS: Record<Part["id"], ReturnType<typeof msg>> = {
  data: msg`Data`,
  code: msg`Code`,
  results: msg`Kept results`,
  environment: msg`Environment`,
  plan: msg`Study plan`,
  references: msg`References`,
  manuscript: msg`Manuscript`,
  other: msg`Other files`,
};
/** The roles as CRediT writes them. */
const ROLES: Record<(typeof CREDIT_ROLES)[number], ReturnType<typeof msg>> = {
  conceptualization: msg`Conceptualization`,
  "data-curation": msg`Data curation`,
  "formal-analysis": msg`Formal analysis`,
  "funding-acquisition": msg`Funding acquisition`,
  investigation: msg`Investigation`,
  methodology: msg`Methodology`,
  "project-administration": msg`Project administration`,
  resources: msg`Resources`,
  software: msg`Software`,
  supervision: msg`Supervision`,
  validation: msg`Validation`,
  visualization: msg`Visualization`,
  "writing-original-draft": msg`Writing – original draft`,
  "writing-review-editing": msg`Writing – review & editing`,
};
const LICENCES: Record<
  (typeof DATA_LICENCES)[number] | (typeof CODE_LICENCES)[number],
  ReturnType<typeof msg>
> = {
  "CC-BY-4.0": msg`CC BY 4.0: others may use them if they cite you`,
  "CC0-1.0": msg`CC0 1.0: others may use them with no conditions`,
  MIT: msg`MIT: others may use it and must keep your name`,
  "BSD-3-Clause": msg`BSD 3-Clause: the same, and your name does not endorse theirs`,
  "Apache-2.0": msg`Apache 2.0: the same as MIT, and it covers patents`,
  "GPL-3.0-or-later": msg`GPL 3.0: what is made with it stays open`,
};
const WAYS: Record<Read["way"], ReturnType<typeof msg>> = {
  open: msg`Anyone can get them`,
  request: msg`They are given to who asks for them`,
  closed: msg`They cannot be shared`,
};
const SAYS: Record<PartFile["says"][number], ReturnType<typeof msg>> = {
  mail: msg`has e-mail addresses`,
  folder: msg`has a path that exists only on your computer`,
  key: msg`has something like a password`,
  licensed: msg`says that it has a Creative Commons licence: look at its terms`,
  open: msg`anybody can read it: look at its licence`,
  theirs: msg`belongs to who published it`,
};

/** Where what is missing is put: a field of the page, somebody new, or a file in the list. */
type Goal = { readonly field: string } | { readonly file: string } | "people";

/** What to look at before it is public, and the way to it. A result that did not come out the same has its page. */
function LackRow({ lack, onGo }: { lack: Lack; onGo(to: Goal): void }) {
  const { t } = useLingui();
  const { what, path = "", reads = "", says, title = "", data = [], count = 0, of = 0 } = lack;
  const words: Record<Lack["what"], () => string> = {
    title: () => t`It has no title.`,
    description: () => t`It has no description.`,
    dataLicence: () => t`It has no licence for the data, so nobody may use them again.`,
    codeLicence: () => t`It has no licence for the code, so nobody may use it again.`,
    people: () => t`It does not say who made it.`,
    environment: () => t`It does not say which programs the code needs.`,
    reads: () => t`${path} reads ${reads}, and it does not go in.`,
    says: () => {
      const found = says === undefined ? "" : t(SAYS[says]);
      // An article is known by its title.
      const which = title || path;
      return says === "open" ? `${which}: ${found}.` : t`${which} ${found}.`;
    },
    oldData: () => t`${title} was made with an earlier version of ${listOf(data)}.`,
    notSame: () =>
      plural(of, {
        one: "Your result did not come out the same the last time it ran.",
        other: `${count} of your # results did not come out the same the last time they ran.`,
      }),
    notRun: () => t`Your results have not run again from the beginning.`,
  };
  const pages: Partial<Record<Lack["what"], readonly [href: string, words: string, of?: string]>> =
    {
      environment: [HREF.environments, t`See the environments`],
      oldData: [HREF["kept-results"], t`See it`, title],
      notSame: [HREF["kept-results"], t`See them`],
      notRun: [HREF["kept-results"], t`Run them again`],
    };
  const goals: Partial<Record<Lack["what"], readonly [goal: Goal, words: string, of?: string]>> = {
    title: [{ field: "dp-title" }, t`Write it`],
    description: [{ field: "dp-description" }, t`Write it`],
    dataLicence: [{ field: "dp-data" }, t`Choose it`],
    codeLicence: [{ field: "dp-code" }, t`Choose it`],
    people: ["people", t`Say who`],
    reads: [{ file: reads }, t`See it`, reads],
    says: [{ file: path }, t`See it`, title || path],
  };
  const page = pages[what];
  const goal = goals[what];
  const named = ([, words, of]: readonly [unknown, string, string?]) =>
    of === undefined ? undefined : `${words}: ${of}`;
  return (
    <li>
      <Icon name="alert" />
      <span>
        {words[what]()}{" "}
        {page !== undefined && (
          <a className="cite" href={page[0]} aria-label={named(page)}>
            {page[1]}
          </a>
        )}
        {goal !== undefined && (
          <button
            className="cite"
            type="button"
            aria-label={named(goal)}
            onClick={() => onGo(goal[0])}
          >
            {goal[1]}
          </button>
        )}
      </span>
    </li>
  );
}

function Lacks({ lacks, onGo }: { lacks: readonly Lack[]; onGo(to: Goal): void }) {
  const { t } = useLingui();
  const [all, setAll] = useState(false);
  const id = useId();
  return (
    <section aria-label={t`Before you deposit it`}>
      <h2>
        <Trans>Before you deposit it</Trans>
      </h2>
      <ul className="dp-lacks" id={id}>
        {(all ? lacks : lacks.slice(0, MOST_LACKS)).map((lack) => (
          <LackRow key={JSON.stringify(lack)} lack={lack} onGo={onGo} />
        ))}
      </ul>
      {lacks.length > MOST_LACKS && (
        <ShowMore
          expanded={all}
          controls={id}
          collapsedLabel={t`Show all ${lacks.length}`}
          expandedLabel={t`Show fewer`}
          onToggle={() => setAll(!all)}
        />
      )}
    </section>
  );
}

function PartRow({
  part,
  wanted,
  onShown,
  onSave,
}: {
  part: Part;
  /** The file somebody asked to see: its part unfolds, and it takes the focus. */
  wanted: string | undefined;
  onShown(): void;
  onSave(change: Save): void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const id = useId();
  const { files } = part;
  const row = useRef<HTMLLIElement>(null);
  const at = wanted === undefined ? -1 : files.findIndex(({ path }) => path === wanted);
  const seen = open && (all || at < MOST_ROWS);
  useEffect(() => {
    if (at < 0) return;
    if (!seen) {
      setOpen(true);
      if (at >= MOST_ROWS) setAll(true);
      return;
    }
    // A file of a part that stays out cannot be put in alone: the part takes the focus.
    const boxes = row.current?.querySelectorAll<HTMLInputElement>("input");
    (part.goes ? boxes?.[at + 1] : boxes?.[0])?.focus();
    onShown();
  }, [at, seen, part.goes, onShown]);
  const name = t(PARTS[part.id]);
  const going = files.filter(({ goes }) => goes);
  const weight = size(
    (going.length === 0 ? files : going).reduce((sum, { bytes }) => sum + bytes, 0),
  );
  const count = plural(files.length, { one: "# file", other: "# files" });
  const day = part.at === undefined ? "" : dayOf(part.at);
  const environment = part.name ?? "";
  const { references = 0, passages = 0 } = part;
  const used = [
    plural(references, { one: "# reference", other: "# references" }),
    ...(passages === 0 ? [] : [plural(passages, { one: "# passage", other: "# passages" })]),
    ...(going.length === 0
      ? []
      : [`${plural(going.length, { one: "# article", other: "# articles" })}, ${weight}`]),
  ].join(", ");
  const meta =
    part.id === "references"
      ? used
      : part.id === "environment"
        ? t`${environment}, with the exact versions`
        : part.id === "plan"
          ? t`fixed on ${day}`
          : going.length === files.length
            ? `${count}, ${weight}`
            : `${plural(files.length, { one: `${going.length} of # file`, other: `${going.length} of # files` })}, ${weight}`;
  return (
    <li ref={row}>
      <div className="dp-row">
        <label>
          <input
            type="checkbox"
            checked={part.goes}
            onChange={({ target }) => onSave({ part: { id: part.id, goes: target.checked } })}
          />
          <span>{name}</span>
          <span className="meta trunc">{meta}</span>
        </label>
        {files.length > 0 && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            aria-expanded={open}
            aria-label={t`Files: ${name}`}
            onClick={() => setOpen(!open)}
          >
            <Trans>Files</Trans>
          </button>
        )}
      </div>
      {open && (
        <ul className="dp-files" aria-label={name} id={id}>
          {(all ? files : files.slice(0, MOST_ROWS)).map((file) => (
            <li className="dp-row" key={file.path}>
              <label>
                <input
                  type="checkbox"
                  checked={part.goes && file.goes}
                  disabled={!part.goes}
                  onChange={({ target }) =>
                    onSave({ file: { path: file.path, goes: target.checked } })
                  }
                />
                <span className="trunc" title={file.path}>
                  {file.title ?? file.path}
                </span>
              </label>
              {file.says.map((says) => (
                <span className="dp-says" key={says}>
                  <Icon name="alert" size="sm" />
                  {t(SAYS[says])}
                </span>
              ))}
              <span className="meta">{size(file.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      {open && files.length > MOST_ROWS && (
        <ShowMore
          expanded={all}
          controls={id}
          collapsedLabel={t`Show all ${files.length}`}
          expandedLabel={t`Show fewer`}
          onToggle={() => setAll(!all)}
        />
      )}
    </li>
  );
}

function Licence<T extends keyof typeof LICENCES>({
  id,
  label,
  all,
  chosen,
  onChoose,
}: {
  id: string;
  label: ReactNode;
  all: readonly T[];
  chosen: T | "";
  onChoose(licence: T | ""): void;
}) {
  const { t } = useLingui();
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        className="select"
        id={id}
        value={chosen}
        onChange={({ target }) => onChoose(target.value as T | "")}
      >
        <option value="">{t`Choose one`}</option>
        {all.map((licence) => (
          <option key={licence} value={licence}>
            {t(LICENCES[licence])}
          </option>
        ))}
      </select>
    </div>
  );
}

type Finish = RefObject<(() => Promise<boolean>) | undefined>;

const NOBODY: Person = { name: "", orcid: "", roles: [] };

/** Somebody and what they did, while it is written. Without a name there is nobody. */
function PersonForm({
  person,
  finish,
  onDone,
}: {
  person: Person;
  /** Ends it from outside, as *Done* does. False when it cannot be kept as it is. */
  finish: Finish;
  onDone(person: Person | undefined): Promise<void>;
}) {
  const { t } = useLingui();
  const [now, setNow] = useState(person);
  const [wrong, setWrong] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => name.current?.focus(), []);
  const orcid = now.orcid
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, "")
    .toUpperCase();
  const done = async () => {
    if (orcid !== "" && !isOrcid(orcid)) {
      setWrong(true);
      return false;
    }
    await onDone(now.name.trim() === "" ? undefined : { ...now, name: now.name.trim(), orcid });
    return true;
  };
  useEffect(() => {
    finish.current = done;
    return () => {
      finish.current = undefined;
    };
  });
  return (
    <form
      className="dp-form"
      onSubmit={(event) => {
        event.preventDefault();
        void done();
      }}
    >
      <div>
        <label className="field-label" htmlFor="dp-name">
          <Trans>Name</Trans>
        </label>
        <input
          className="input"
          id="dp-name"
          ref={name}
          value={now.name}
          onChange={({ target }) => setNow({ ...now, name: target.value })}
        />
      </div>
      <div>
        <label className="field-label" htmlFor="dp-orcid">
          <Trans>ORCID, if they have one</Trans>
        </label>
        <input
          className="input"
          id="dp-orcid"
          value={now.orcid}
          placeholder="0000-0000-0000-0000"
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? "dp-orcid-wrong" : undefined}
          onChange={({ target }) => {
            setWrong(false);
            setNow({ ...now, orcid: target.value });
          }}
        />
        {wrong && (
          <p className="field-error" id="dp-orcid-wrong" role="alert">
            <Icon name="alert" size="sm" />
            <Trans>This is not an ORCID. Copy it from their page at orcid.org.</Trans>
          </p>
        )}
      </div>
      <fieldset className="dp-roles is-wide">
        <legend className="field-label">
          <Trans>What they did</Trans>
        </legend>
        {CREDIT_ROLES.map((role) => (
          <label key={role}>
            <input
              type="checkbox"
              checked={now.roles.includes(role)}
              onChange={({ target }) =>
                setNow({
                  ...now,
                  roles: CREDIT_ROLES.filter((one) =>
                    one === role ? target.checked : now.roles.includes(one),
                  ),
                })
              }
            />
            {t(ROLES[role])}
          </label>
        ))}
      </fieldset>
      <div className="dp-acts is-wide">
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          onClick={() => void onDone(undefined)}
        >
          <Trans>Remove</Trans>
        </button>
        <button className="btn btn-sm" type="submit">
          <Trans>Done</Trans>
        </button>
      </div>
    </form>
  );
}

function People({
  people,
  at,
  finish,
  onAt: setAt,
  onSave,
}: {
  people: readonly Person[];
  /** The one that is being written; one after the last is new. */
  at: number | undefined;
  finish: Finish;
  onAt(at: number | undefined): void;
  onSave(change: Save): Promise<void>;
}) {
  const { t } = useLingui();
  const shown = at === people.length ? [...people, NOBODY] : people;
  return (
    <section aria-label={t`Who did what`}>
      <h2>
        <Trans>Who did what</Trans>
      </h2>
      <ul className="dp-rows">
        {shown.map((person, index) => (
          // Two people can have the same name, and the list only changes as a whole.
          // biome-ignore lint/suspicious/noArrayIndexKey: their place is what they are known by.
          <li key={index}>
            {at === index ? (
              <PersonForm
                person={person}
                finish={finish}
                onDone={(next) => {
                  setAt(undefined);
                  const all = people.slice();
                  all.splice(index, 1, ...(next === undefined ? [] : [next]));
                  return onSave({ people: all });
                }}
              />
            ) : (
              <div className="dp-row">
                <div className="grow">
                  <p>
                    {person.name}{" "}
                    {person.orcid !== "" && <span className="meta">{person.orcid}</span>}
                  </p>
                  <p className="meta">
                    {person.roles.length === 0
                      ? t`It does not say yet what they did.`
                      : person.roles.map((role) => t(ROLES[role])).join(", ")}
                  </p>
                </div>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Change ${person.name}`}
                  onClick={() => setAt(index)}
                >
                  <Trans>Change</Trans>
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {at === undefined && (
        <p className="dp-lacks">
          <button className="btn btn-sm" type="button" onClick={() => setAt(people.length)}>
            <Icon name="plus" />
            <Trans>Add somebody</Trans>
          </button>
        </p>
      )}
    </section>
  );
}

function StatementText({
  which,
  title,
  words,
  help,
  manuscript,
  onProblem,
}: {
  which: Statement;
  title: string;
  words: string;
  help: ReactNode;
  manuscript: string | undefined;
  onProblem(problem: string | undefined): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [put, setPut] = useState<string>();
  const [copied, setCopied] = useState(false);
  const suggest = async (path: string) => {
    onProblem(undefined);
    try {
      await bridge.request("deposit.statement.put", { path, which });
      setPut(path);
    } catch (failure) {
      onProblem(messageOf(failure));
    }
  };
  return (
    <div className="dp-text">
      <h3>{title}</h3>
      {words === "" ? (
        <p className="meta">{help}</p>
      ) : (
        <>
          <blockquote className="quote">{words}</blockquote>
          {put !== undefined && (
            <p className="meta" role="status">
              <Trans>Suggested in {put}, before the references.</Trans>{" "}
              <a
                className="cite"
                href={HREF.files}
                onClick={(event) => {
                  event.preventDefault();
                  goFile(put);
                }}
              >
                <Trans>Open it</Trans>
              </a>
            </p>
          )}
          <div className="card-actions">
            {manuscript !== undefined && (
              <button
                className="btn btn-sm"
                type="button"
                aria-label={t`Put in the manuscript: ${title}`}
                onClick={() => void suggest(manuscript)}
              >
                <Trans>Put in the manuscript</Trans>
              </button>
            )}
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              aria-label={t`Copy: ${title}`}
              onClick={() => void copyText(words).then(setCopied)}
            >
              {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Page({ read: kept, onAsked }: { read: Read; onAsked(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [problem, setProblem] = useState<string>();
  const [writing, setWriting] = useState<number>();
  const [wanted, setWanted] = useState<string>();
  const shown = useCallback(() => setWanted(undefined), []);
  const [typed, setTyped] = useState<Typed>({});
  const waiting = useRef<Typed>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What was said and is not in what was read yet. */
  const [pending, setPending] = useState<readonly Save[]>([]);
  const saved = useRef(new Set<Save>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: what was read again has everything that was saved before.
  useEffect(() => {
    setPending((all) => all.filter((one) => !saved.current.has(one)));
    saved.current.clear();
  }, [kept]);
  const read = pending.reduce(withChange, kept);
  const { parts, people, making, made, failed, statements, lacks } = read;
  const said = { ...read, ...typed };

  const save = useCallback(
    async (change: Save) => {
      setProblem(undefined);
      setPending((all) => [...all, change]);
      try {
        await bridge.request("deposit.save", change);
        saved.current.add(change);
      } catch (failure) {
        setPending((all) => all.filter((one) => one !== change));
        setProblem(messageOf(failure));
      }
    },
    [bridge],
  );
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const change = waiting.current;
    waiting.current = {};
    if (Object.keys(change).length > 0) await save(change);
  }, [save]);
  const finish: Finish = useRef(undefined);
  // Leaving the page keeps what was typed last.
  useEffect(
    () => () => {
      void finish.current?.();
      void flush();
    },
    [flush],
  );
  const type = (change: Typed) => {
    setTyped((before) => ({ ...before, ...change }));
    waiting.current = { ...waiting.current, ...change };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_MS);
  };
  const ask = async (method: "deposit.make" | "deposit.stop") => {
    setProblem(undefined);
    try {
      // Somebody who is being written goes in too: *Done* is not asked for.
      if (method === "deposit.make" && (await finish.current?.()) === false) return;
      await flush();
      await bridge.request(method, {});
      onAsked();
    } catch (failure) {
      setProblem(messageOf(failure));
    }
  };

  const go = (to: Goal) => {
    if (to === "people") setWriting(people.length);
    else if ("file" in to) setWanted(to.file);
    else document.getElementById(to.field)?.focus();
  };

  const nothing = !parts.some(({ files }) => files.length > 0);
  if (nothing)
    return (
      <div className="env-scroll">
        <header className="env-head">
          <div className="grow">
            <div className="env-title-row">
              <h1>
                <Trans>Package to deposit</Trans>
              </h1>
            </div>
            <p className="meta" role="status">
              <Trans>
                Nothing to put in yet. When the project has data, a script or a notebook, you can
                make here the package that a repository keeps.
              </Trans>
            </p>
          </div>
        </header>
      </div>
    );

  const { done = 0, of = 0 } = making ?? {};
  const failedAt = failed === undefined ? "" : when(failed.at);
  const failure = failed?.problem ?? "";
  const madeAt = made === undefined ? "" : when(made.at);
  const files = plural(made?.files ?? 0, { one: "# file", other: "# files" });
  const weight = size(made?.bytes);
  const open = said.way === "open";
  const manuscript = mainManuscript({
    files: read.manuscripts.map((path) => ({ path })),
    main: read.main,
  });
  return (
    <div className="env-scroll">
      <header className="env-head">
        <div className="grow">
          <div className="env-title-row">
            <h1>
              <Trans>Package to deposit</Trans>
            </h1>
          </div>
          <p className="meta" role="status">
            {making !== undefined
              ? t`Making it, ${done} of ${of} files. You can go on with your work.`
              : failed !== undefined
                ? t`It could not be made ${failedAt}. ${failure}`
                : t`One folder that a repository and other programs can read, and its .zip. You deposit it: nothing is sent from here.`}
          </p>
        </div>
        {making !== undefined ? (
          <button className="btn btn-sm" type="button" onClick={() => void ask("deposit.stop")}>
            <Trans>Stop</Trans>
          </button>
        ) : (
          <button
            className="btn btn-sm btn-primary"
            type="button"
            onClick={() => void ask("deposit.make")}
          >
            {made === undefined ? <Trans>Make the package</Trans> : <Trans>Make it again</Trans>}
          </button>
        )}
      </header>
      <div className="dp-list">
        {problem !== undefined && <Failure>{problem}</Failure>}
        {made !== undefined && (
          <div className="notice dp-made">
            <Icon name="check" />
            <p>
              <Trans>
                Made {madeAt}: {files}, {weight}.
              </Trans>
              {made.changed && (
                <>
                  {" "}
                  <Trans>Something of it has changed since.</Trans>
                </>
              )}
              {made.zip === undefined && (
                <>
                  {" "}
                  <Trans>It has no .zip: it is too large for one.</Trans>
                </>
              )}
            </p>
            <button
              className="btn btn-sm"
              type="button"
              disabled={!isDesktop()}
              title={isDesktop() ? undefined : t`It needs the desktop app`}
              onClick={() =>
                void desktop(bridge).request("shell.showPath", { path: made.zip ?? made.folder })
              }
            >
              <Icon name="folder-open" />
              <Trans>Show the folder</Trans>
            </button>
          </div>
        )}
        {lacks.length > 0 && <Lacks lacks={lacks} onGo={go} />}
        <section aria-label={t`What goes in`}>
          <h2>
            <Trans>What goes in</Trans>
          </h2>
          <ul className="dp-rows">
            {parts.map((part) => (
              <PartRow
                key={part.id}
                part={part}
                wanted={wanted}
                onShown={shown}
                onSave={(change) => void save(change)}
              />
            ))}
          </ul>
          <p className="field-help">
            <Trans>
              An article of your library belongs to who published it: it stays out until you put it
              in.
            </Trans>
            {read.truncated && (
              <>
                {" "}
                <Trans>
                  The project has too many files to look at all of them: some are not here.
                </Trans>
              </>
            )}
          </p>
        </section>
        <section aria-label={t`What it is`}>
          <h2>
            <Trans>What it is</Trans>
          </h2>
          <div className="dp-form">
            <div className="is-wide">
              <label className="field-label" htmlFor="dp-title">
                <Trans>Title</Trans>
              </label>
              <input
                className="input"
                id="dp-title"
                value={said.title}
                onChange={({ target }) => type({ title: target.value })}
              />
            </div>
            <div className="is-wide">
              <label className="field-label" htmlFor="dp-description">
                <Trans>Description</Trans>
              </label>
              <textarea
                className="textarea"
                id="dp-description"
                rows={3}
                value={said.description}
                onChange={({ target }) => type({ description: target.value })}
              />
              <p className="field-help">
                <Trans>
                  What somebody has to know to use it: what was measured, how, and what each file
                  is.
                </Trans>
              </p>
            </div>
            <Licence
              id="dp-data"
              label={<Trans>Licence of the data</Trans>}
              all={DATA_LICENCES}
              chosen={said.dataLicence}
              onChoose={(dataLicence) => void save({ dataLicence })}
            />
            <Licence
              id="dp-code"
              label={<Trans>Licence of the code</Trans>}
              all={CODE_LICENCES}
              chosen={said.codeLicence}
              onChoose={(codeLicence) => void save({ codeLicence })}
            />
          </div>
        </section>
        <People people={people} at={writing} finish={finish} onAt={setWriting} onSave={save} />
        <section aria-label={t`What the manuscript says`}>
          <h2>
            <Trans>What the manuscript says</Trans>
          </h2>
          <fieldset className="dp-ways">
            <legend className="field-label">
              <Trans>The data and the code</Trans>
            </legend>
            {DEPOSIT_WAYS.map((way) => (
              <label key={way}>
                <input
                  type="radio"
                  name="way"
                  value={way}
                  checked={said.way === way}
                  onChange={() => void save({ way })}
                />
                {t(WAYS[way])}
              </label>
            ))}
          </fieldset>
          {open ? (
            <>
              <label className="field-label" htmlFor="dp-place">
                <Trans>Where they are</Trans>
              </label>
              <input
                className="input"
                id="dp-place"
                value={said.place}
                placeholder="https://doi.org/…"
                onChange={({ target }) => type({ place: target.value })}
              />
              <p className="field-help">
                <Trans>
                  The DOI that the repository gives you. Zenodo and others give one before you
                  publish.
                </Trans>
              </p>
            </>
          ) : (
            <>
              <label className="field-label" htmlFor="dp-reason">
                <Trans>Why</Trans>
              </label>
              <input
                className="input"
                id="dp-reason"
                value={said.reason}
                onChange={({ target }) => type({ reason: target.value })}
              />
            </>
          )}
          <StatementText
            which="availability"
            title={t`Data availability`}
            words={statements.availability}
            help={
              open ? (
                <Trans>It is written when you say where they are.</Trans>
              ) : (
                <Trans>It is written when you say why.</Trans>
              )
            }
            manuscript={manuscript}
            onProblem={setProblem}
          />
          <StatementText
            which="contributions"
            title={t`Author contributions`}
            words={statements.contributions}
            help={<Trans>It is written when you say what each one did.</Trans>}
            manuscript={manuscript}
            onProblem={setProblem}
          />
        </section>
      </div>
    </div>
  );
}

/** The package to deposit (deposit.html, ADR-0093): what goes in, what is said of it, who did what, and the two statements. */
export function Deposit() {
  const { t } = useLingui();
  const deposit = useRequest("deposit.read", {});
  useEvent("deposit.changed", deposit.reload);
  // What can go in is what the project has.
  useEvent("files.changed", deposit.reload);
  useEvent("results.check.changed", deposit.reload);
  return (
    <>
      <main className="main an-main" aria-label={t`Package to deposit`}>
        {deposit.data === undefined ? (
          <p className="empty">{deposit.error ?? <Trans>Loading…</Trans>}</p>
        ) : (
          <Page read={deposit.data} onAsked={deposit.reload} />
        )}
      </main>
      <AgentDock
        placeholder={t`Ask about this package`}
        about={t`The package to deposit`}
        subject="About the package to deposit"
      />
    </>
  );
}

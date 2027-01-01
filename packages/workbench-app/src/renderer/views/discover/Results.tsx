import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { listOf } from "../../i18n/list";
import { PRODUCT_NAME } from "../../product";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { MenuPanel } from "../../ui/MenuPanel";
import { goToRow } from "../../ui/roving";
import { Segment } from "../../ui/Segment";
import {
  dayWords,
  type FoundSet,
  markOf,
  type SentQuery,
  SHOWS,
  type Show,
  shownWorks,
  toAdd,
  type Verdict,
  workMeta,
} from "./found";
import { useMarkWords, VerdictMark } from "./marks";
import type { Found } from "./types";

const KEY_VERDICT: Readonly<Record<string, Verdict>> = {
  r: "relevant",
  u: "unclear",
  n: "not_relevant",
};

/** "What each source gave", and what is not in the list and why (ADR-0074 decision 8). */
function Coverage({ found, nameOf }: { found: FoundSet; nameOf(id: string): string }) {
  const { t, i18n } = useLingui();
  const number = (n: number | undefined) => (n === undefined ? "–" : n.toLocaleString(i18n.locale));
  const hidden = found.hidden.length;
  return (
    <div className="lit-cov" id="cov-t">
      <table className="table is-wrap" aria-label={t`What each source gave`}>
        <thead>
          <tr>
            <th scope="col">
              <Trans>Source</Trans>
            </th>
            <th scope="col" className="num">
              <Trans>Kept</Trans>
            </th>
            <th scope="col" className="num">
              <Trans>It says it has</Trans>
            </th>
            <th scope="col">
              <Trans>Read</Trans>
            </th>
          </tr>
        </thead>
        <tbody>
          {found.sources.map((source) => (
            <tr key={source.id}>
              <th scope="row">{nameOf(source.id)}</th>
              <td className="num">{number(source.kept)}</td>
              <td className="num">{number(source.total)}</td>
              <td>{source.read}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="meta">
        {found.notes.join(" ")}{" "}
        {hidden > 0 &&
          t`${plural(hidden, {
            one: "# more is not listed: its DOI does not exist.",
            other: "# more are not listed: their DOI does not exist.",
          })}`}
      </p>
      {hidden > 0 && (
        <Fold
          label={<Trans>Works that are not listed</Trans>}
          end={<span className="meta">{hidden}</span>}
        >
          <ul className="meta">
            {found.hidden.map((work) => (
              <li key={work.doi}>
                {[work.title, work.year, work.venue, work.doi, nameOf(work.provider)]
                  .filter(Boolean)
                  .join(" · ")}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

/** How many sources that did not answer are named in the words over the table. */
const NAMED_SILENT = 2;

/** "4 of 5 sources answered, Semantic Scholar did not": the words that open the table are a button. */
function Answered({
  found,
  open,
  onToggle,
  nameOf,
}: {
  found: FoundSet;
  open: boolean;
  onToggle(): void;
  nameOf(id: string): string;
}) {
  const all = found.sources.length;
  const silent = found.sources.filter((source) => !source.answered);
  const answered = all - silent.length;
  const [only] = silent;
  const button = (words: ReactNode) => (
    <button
      className="lnk"
      type="button"
      id="cov"
      aria-expanded={open}
      aria-controls="cov-t"
      onClick={onToggle}
    >
      {words}
    </button>
  );
  if (only === undefined)
    return button(
      all === 1 ? <Trans>1 source answered</Trans> : <Trans>all {all} sources answered</Trans>,
    );
  // One or two are named, as the page names the one it draws; of more, the table under these words names each.
  const name = listOf(silent.slice(0, NAMED_SILENT).map(({ id }) => nameOf(id)));
  const others = silent.length;
  return (
    <>
      <Trans>
        {answered} of {all} sources answered,
      </Trans>{" "}
      {button(
        others <= NAMED_SILENT ? <Trans>{name} did not</Trans> : <Trans>{others} did not</Trans>,
      )}
    </>
  );
}

type Shown = Show | "new" | "changed";

/** A search that is saved already: whether it is watched every week, and when it was last looked at. */
export interface Watch {
  readonly weekly: boolean;
  readonly checkedAt?: string | undefined;
  /** The last look was not complete. */
  readonly failure?: { readonly at: string; readonly reason: string } | undefined;
  /** The works no earlier run had, and since when they are new. */
  readonly keys: ReadonlySet<string>;
  /** The works it had that a source describes otherwise now. */
  readonly changed: ReadonlySet<string>;
  readonly since?: string | undefined;
}

/** *Save*: a name, whether new works are looked for every week, and a row in the side panel. */
function SaveSearch({
  name: proposed,
  cannot,
  watch,
  onSave,
}: {
  name: string;
  /** Why this search cannot be saved, in words. */
  cannot: string | undefined;
  /** How it is saved now, when it is. */
  watch: Watch | undefined;
  onSave(name: string, weekly: boolean): Promise<boolean>;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [weekly, setWeekly] = useState(true);
  const looked = watch?.checkedAt && dayWords(watch.checkedAt, new Date());
  const failed = watch?.failure && dayWords(watch.failure.at, new Date());
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = (back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  };
  return (
    <div className="menu-anchor" ref={anchor}>
      <button
        className="btn btn-sm"
        type="button"
        id="save"
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="save-menu"
        disabled={cannot !== undefined}
        title={cannot}
        onClick={() => {
          setName(proposed);
          setWeekly(watch?.weekly ?? true);
          setOpen(!open);
        }}
      >
        <Icon name="bookmark" />
        <Trans>Save</Trans>
      </button>
      {open && (
        <MenuPanel
          label={t`Save this search`}
          anchor={anchor}
          className="menu-form"
          id="save-menu"
          onClose={close}
        >
          <form
            className="save-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() === "") return;
              void onSave(name.trim(), weekly).then((saved) => saved && close(true));
            }}
          >
            <label className="field-label" htmlFor="sname">
              <Trans>Name</Trans>
            </label>
            <input
              className="input"
              id="sname"
              autoComplete="off"
              value={name}
              onFocus={({ currentTarget: field }) =>
                // Typing replaces the proposed name, and its first words are the ones to read.
                requestAnimationFrame(() => {
                  field.select();
                  field.scrollLeft = 0;
                })
              }
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <label className="save-watch">
              <input
                type="checkbox"
                checked={weekly}
                onChange={(event) => setWeekly(event.currentTarget.checked)}
              />{" "}
              <Trans>Look for new works every week</Trans>
            </label>
            <p className="meta">
              {t`While ${PRODUCT_NAME} is open. New works wait here; nothing enters your library by itself.`}
            </p>
            {watch?.weekly === true && (looked || failed) && (
              <p className="meta" id="watched" title={watch.failure?.reason}>
                {looked && <Trans>Last looked: {looked}.</Trans>}{" "}
                {failed && <Trans>Some sources did not answer: {failed}.</Trans>}
              </p>
            )}
            <button className="btn btn-primary btn-sm" type="submit" disabled={name.trim() === ""}>
              <Trans>Save search</Trans>
            </button>
          </form>
        </MenuPanel>
      )}
    </div>
  );
}

/** The results of a search: its title, what the sources gave, and one list to decide (ADR-0074 decisions 3 to 8). */
export function Results({
  title,
  years,
  queries,
  found,
  loading,
  selected,
  nameOf,
  more,
  saveName,
  watch,
  cannotSave,
  cannotAdd,
  children,
  onBack,
  onEdit,
  onSave,
  onSelect,
  onJudge,
  onAdd,
}: {
  title: string;
  years: string | undefined;
  /** What was sent, when words were; a search from the person's works has none. */
  queries: readonly SentQuery[];
  /** Undefined until it is read, or while the search runs. */
  found: FoundSet | undefined;
  loading: boolean;
  selected: string | undefined;
  nameOf(id: string): string;
  more: readonly MenuRow[];
  saveName: string;
  /** Present when this search is saved. */
  watch: Watch | undefined;
  cannotSave: string | undefined;
  cannotAdd: string | undefined;
  /** The search while it runs, and what went wrong. */
  children?: ReactNode;
  onBack(): void;
  onEdit(query: SentQuery | undefined): void;
  onSave(name: string, weekly: boolean): Promise<boolean>;
  onSelect(key: string): void;
  onJudge(work: Found, verdict: Verdict): void;
  onAdd(works: readonly Found[]): void;
}) {
  const { t, i18n } = useLingui();
  const words = useMarkWords();
  const [covered, setCovered] = useState(false);
  const [show, setShow] = useState<Shown>("all");
  const body = useRef<HTMLTableSectionElement>(null);
  const works = found?.works ?? [];
  // What is in a library already is no news, wherever it came from.
  const isNew = (work: Found) => work.library === null && watch?.keys.has(work.key) === true;
  const fresh = watch?.since === undefined ? 0 : works.filter(isNew).length;
  // Here a work of a library counts: what it says there is what the source said before.
  const isChanged = (work: Found) => watch?.changed.has(work.key) === true;
  const altered = watch?.since === undefined ? 0 : works.filter(isChanged).length;
  const since = watch?.since && dayWords(watch.since, new Date());
  const news =
    fresh > 0 && altered > 0
      ? t`${fresh} new and ${altered} changed since ${since}`
      : fresh > 0
        ? t`${plural(fresh, { one: `# new since ${since}`, other: `# new since ${since}` })}`
        : altered > 0
          ? t`${plural(altered, { one: `# changed since ${since}`, other: `# changed since ${since}` })}`
          : undefined;
  const listed =
    show === "new"
      ? works.filter(isNew)
      : show === "changed"
        ? works.filter(isChanged)
        : shownWorks(works, show);
  // What is selected can be out of what is shown: then the first row is the way in.
  const current = listed.some((work) => work.key === selected) ? selected : listed[0]?.key;
  const adding = toAdd(works);
  const count = works.length;
  const relevant = adding.length;
  const goTo = (key: string) =>
    goToRow(
      () => onSelect(key),
      () => [...(body.current?.rows ?? [])].find((row) => row.dataset.key === key),
    );
  const onKey = (event: KeyboardEvent, work: Found, at: number) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const verdict = KEY_VERDICT[event.key.toLowerCase()];
    const next =
      event.key === "ArrowDown"
        ? listed[at + 1]
        : event.key === "ArrowUp"
          ? listed[at - 1]
          : event.key === "Home"
            ? listed[0]
            : event.key === "End"
              ? listed.at(-1)
              : undefined;
    if (verdict !== undefined) {
      event.preventDefault();
      onJudge(work, verdict);
      const stays =
        show === "all" ||
        show === "new" ||
        show === "changed" ||
        show === (verdict === "not_relevant" ? "not" : verdict);
      const after = stays ? work : (listed[at + 1] ?? listed[at - 1]);
      if (after !== undefined) goTo(after.key);
    } else if (next !== undefined) {
      event.preventDefault();
      goTo(next.key);
    }
  };
  const many = queries.length;
  return (
    <section className="lit-results" id="results" aria-label={t`Search results`}>
      <div className="lit-head">
        <button
          className="btn btn-ghost btn-icon"
          type="button"
          id="back"
          aria-label={t`New search`}
          title={t`New search`}
          onClick={onBack}
        >
          <Icon name="arrow-left" />
        </button>
        <div className="grow">
          <h1 className="lit-q">{title}</h1>
          <p className="meta">
            {many > 1 ? (
              <MenuButton
                id="edit-q"
                className="lnk"
                label={t`See and edit the ${many} searches`}
                rows={queries.map((query, i) => ({
                  label: `${i + 1}. ${query.query.replace(/\s+/g, " ")}`,
                  icon: "pencil",
                  run: () => onEdit(query),
                }))}
              >
                <Trans>See and edit the {many} searches</Trans>
              </MenuButton>
            ) : (
              <button className="lnk" type="button" id="edit-q" onClick={() => onEdit(queries[0])}>
                <Trans>See and edit the search</Trans>
              </button>
            )}
            {years !== undefined && ` · ${years}`}
            {found !== undefined && (
              <>
                {" · "}
                <Trans>{count.toLocaleString(i18n.locale)} found</Trans>
                {news !== undefined && ` · ${news}`}
                {found.sources.length > 0 && (
                  <>
                    {" · "}
                    <Answered
                      found={found}
                      open={covered}
                      onToggle={() => setCovered(!covered)}
                      nameOf={nameOf}
                    />
                  </>
                )}
              </>
            )}
          </p>
        </div>
        <SaveSearch name={saveName} cannot={cannotSave} watch={watch} onSave={onSave} />
        <MenuButton
          commands={t`Results`}
          id="more"
          className="btn btn-sm btn-ghost btn-icon"
          label={t`More`}
          rows={more}
        />
      </div>
      {covered && found !== undefined && <Coverage found={found} nameOf={nameOf} />}
      {children}
      <div className="lit-bar">
        <Segment<Shown>
          label={t`Show`}
          values={SHOWS.flatMap((value): { value: Shown; label: string; count: number }[] =>
            value === "all"
              ? [
                  { value, label: t`All`, count },
                  ...(fresh > 0
                    ? [
                        {
                          value: "new" as const,
                          label: t({ message: "New", context: "a work" }),
                          count: fresh,
                        },
                      ]
                    : []),
                  ...(altered > 0
                    ? [
                        {
                          value: "changed" as const,
                          label: t({ message: "Changed", context: "a work" }),
                          count: altered,
                        },
                      ]
                    : []),
                ]
              : [{ value, label: words[value], count: shownWorks(works, value).length }],
          )}
          value={show}
          onChange={setShow}
        />
        <span className="grow" />
        <button
          className="btn btn-primary btn-sm"
          type="button"
          disabled={relevant === 0 || cannotAdd !== undefined}
          title={
            cannotAdd ??
            (relevant === 0 ? t`No work marked relevant is missing from your libraries` : undefined)
          }
          onClick={() => onAdd(adding)}
        >
          <Icon name="plus" />
          <Trans>Add {relevant} relevant to library…</Trans>
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region */}
      <div
        className="table-scroll"
        role="region"
        aria-label={t`Works found`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        {listed.length === 0 ? (
          found !== undefined &&
          !loading && (
            <p className="empty">
              {count === 0 ? (
                found.sources.some((source) => source.answered) ? (
                  <Trans>The sources that answered have nothing with this search.</Trans>
                ) : (
                  <Trans>No source answered, so this does not say that nothing exists.</Trans>
                )
              ) : (
                <Trans>No work is in this state.</Trans>
              )}
            </p>
          )
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's grid of rows
          <table className="table lit-table" role="grid" aria-label={t`Works found`}>
            <colgroup>
              <col />
              <col style={{ width: 150 }} />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead className="sr-only">
              <tr>
                <th scope="col">
                  <Trans>Work</Trans>
                </th>
                <th scope="col">
                  <Trans>Relevance</Trans>
                </th>
                <th scope="col">
                  <Trans>Library</Trans>
                </th>
              </tr>
            </thead>
            <tbody ref={body}>
              {listed.map((work, at) => {
                const mark = markOf(work);
                const on = work.key === current;
                const cites = work.citing?.cites.length ?? 0;
                return (
                  <tr
                    key={work.key}
                    data-key={work.key}
                    tabIndex={on ? 0 : -1}
                    aria-selected={on}
                    className={on ? "is-selected" : undefined}
                    onClick={() => onSelect(work.key)}
                    onKeyDown={(event) => onKey(event, work, at)}
                  >
                    <td className="lit">
                      <span className="lit-t">{work.title ?? work.doi ?? work.key}</span>
                      <span className="meta">
                        {workMeta(work)}
                        {cites > 0 &&
                          ` · ${t`${plural(cites, { one: "cites # of yours", other: "cites # of yours" })}`}`}
                      </span>
                    </td>
                    <td className="lit-v">
                      <VerdictMark mark={mark} />
                      {work.relevance.by === "agent" && (
                        <span className="by-ai" title={t`Suggested by the agent`}>
                          <Icon name="sparkle" size="sm" />
                          <span className="sr-only">
                            <Trans>suggested by the agent</Trans>
                          </span>
                        </span>
                      )}
                      {work.relevance.by === "person" && (
                        <span className="meta">
                          <Trans>you</Trans>
                        </span>
                      )}
                    </td>
                    <td className="lit-a">
                      {work.library !== null && (
                        <span className="meta">
                          <Trans>In your library</Trans>
                        </span>
                      )}
                      {fresh > 0 && isNew(work) && (
                        <span className="chip chip-selected is-new">
                          <Trans context="a work">New</Trans>
                        </span>
                      )}
                      {altered > 0 && isChanged(work) && (
                        <span className="chip is-changed">
                          <Trans context="a work">Changed</Trans>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

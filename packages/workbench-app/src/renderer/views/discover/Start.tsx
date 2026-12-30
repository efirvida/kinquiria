import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { discoverHref, type FromProblem, HREF } from "../../route";
import { NeedsModel, useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { Segment } from "../../ui/Segment";
import { ShowMore } from "../../ui/ShowMore";
import { type Location, nameOf } from "../library/types";
import { Builder } from "./Builder";
import { dayWords, type Recent, yearsWords } from "./found";
import type { CitationsView, Provider } from "./types";
import type { Build } from "./useBuild";
import type { SearchVocabulary } from "./useSearchVocabulary";

export type StartFrom = "question" | "works" | "build";
export type Direction = "citations" | "references" | "both";

/** What a new search asks for, whichever way it starts. */
export interface Options {
  readonly question: string;
  /** Absent: any year. A first year nobody chose would hide older works without saying it (ADR-0021). */
  readonly yearFrom?: number | undefined;
  readonly yearTo: number;
  /** The sources the person unticked. */
  readonly without: ReadonlySet<string>;
  /** Works asked of each source. */
  readonly each: number;
  readonly include: string;
  readonly exclude: string;
  /** Works the agent reads at most; 0 is every work. */
  readonly reads: number;
  readonly direction: Direction;
  readonly steps: number;
  readonly requests: number;
}
export const FIRST_OPTIONS = (year: number): Options => ({
  question: "",
  yearTo: year,
  without: new Set(),
  each: 100,
  include: "",
  exclude: "",
  reads: 200,
  direction: "citations",
  steps: 1,
  requests: 500,
});

/** A number field that can be empty while it is written; it goes back to a number inside its limits. */
function Count({
  id,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const inside = (written: string) =>
    Math.min(max, Math.max(min, Math.round(Number(written)) || min));
  return (
    <input
      className="input"
      id={id}
      type="number"
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        const written = event.currentTarget.value;
        setText(written);
        if (written !== "" && inside(written) === Number(written)) onChange(Number(written));
      }}
      onBlur={() => {
        setText(String(inside(text)));
        onChange(inside(text));
      }}
    />
  );
}

/** Years, sources and limits: one line that opens. Each way to start has the ones it uses. */
function SearchOptions({
  from,
  options,
  providers,
  onChange,
}: {
  from: StartFrom;
  options: Options;
  providers: readonly Provider[];
  onChange(change: Partial<Options>): void;
}) {
  const { t } = useLingui();
  const last = new Date().getFullYear();
  const years = Array.from({ length: last - 1899 }, (_, n) => last - n);
  const year = (
    label: string,
    value: number | undefined,
    set: (value: number | undefined) => void,
    any?: string,
  ) => (
    <select
      className="select"
      aria-label={label}
      value={value ?? ""}
      onChange={(event) => set(Number(event.currentTarget.value) || undefined)}
    >
      {any !== undefined && <option value="">{any}</option>}
      {years.map((item) => (
        <option key={item}>{item}</option>
      ))}
    </select>
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group
    <div className="lit-opts" id="opts" role="group" aria-label={t`Years, sources and limits`}>
      <div className="lo-row">
        <span className="field-label" id="lo-y">
          <Trans>Years</Trans>
        </span>
        <div className="lo-in">
          {year(t`From year`, options.yearFrom, (yearFrom) => onChange({ yearFrom }), t`Any`)}
          <span>
            <Trans>to</Trans>
          </span>
          {year(t`To year`, options.yearTo, (yearTo) => onChange({ yearTo: yearTo ?? last }))}
        </div>
      </div>
      {from !== "works" && (
        <>
          <div className="lo-row">
            <span className="field-label">
              <Trans>Sources</Trans>
            </span>
            <div className="lo-in">
              {providers.map(({ id, name, keyState, coverage }) => {
                const missing = keyState === "missing";
                return (
                  <label className="save-watch" key={id} title={coverage}>
                    <input
                      type="checkbox"
                      disabled={missing}
                      checked={!missing && !options.without.has(id)}
                      onChange={(event) => {
                        const without = new Set(options.without);
                        if (event.currentTarget.checked) without.delete(id);
                        else without.add(id);
                        onChange({ without });
                      }}
                    />{" "}
                    {name}
                    {missing && (
                      <>
                        {" "}
                        <span className="meta">
                          <Trans>needs a key</Trans>
                        </span>
                      </>
                    )}
                  </label>
                );
              })}
              <a href={HREF["settings-sources"]}>
                <Trans>Add a key</Trans>
              </a>
            </div>
          </div>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-n">
              <Trans>From each source</Trans>
            </label>
            <div className="lo-in">
              <Count
                id="lo-n"
                min={1}
                max={500}
                value={options.each}
                onChange={(each) => onChange({ each })}
              />
              <span>
                <Trans>works at most</Trans>
              </span>
            </div>
          </div>
        </>
      )}
      {from === "question" && (
        <>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-i">
              <Trans>Relevant if</Trans>
            </label>
            <div className="lo-in">
              <input
                className="input grow"
                id="lo-i"
                maxLength={1000}
                placeholder={t`What a work must be about`}
                value={options.include}
                onChange={(event) => onChange({ include: event.currentTarget.value })}
              />
            </div>
          </div>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-e">
              <Trans>Not relevant if</Trans>
            </label>
            <div className="lo-in">
              <input
                className="input grow"
                id="lo-e"
                maxLength={1000}
                placeholder={t`Even when the words match`}
                value={options.exclude}
                onChange={(event) => onChange({ exclude: event.currentTarget.value })}
              />
            </div>
          </div>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-s">
              <Trans>The agent reads</Trans>
            </label>
            <div className="lo-in" title={t`0 is every work`}>
              <Count
                id="lo-s"
                min={0}
                max={5000}
                value={options.reads}
                onChange={(reads) => onChange({ reads })}
              />
              <span>
                <Trans>works at most</Trans>
              </span>
            </div>
          </div>
        </>
      )}
      {from === "works" && (
        <>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-d">
              <Trans>Steps</Trans>
            </label>
            <div className="lo-in">
              <select
                className="select"
                id="lo-d"
                value={options.steps}
                onChange={(event) => onChange({ steps: Number(event.currentTarget.value) })}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <span>
                <Trans>from your works</Trans>
              </span>
            </div>
          </div>
          <div className="lo-row">
            <label className="field-label" htmlFor="lo-b">
              <Trans>Requests</Trans>
            </label>
            <div className="lo-in">
              <Count
                id="lo-b"
                min={1}
                max={500}
                value={options.requests}
                onChange={(requests) => onChange({ requests })}
              />
              <span>
                <Trans>at most</Trans>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** *Works I have*: the works that cite those of a library, the ones they cite, or both. */
function FromWorks({
  library,
  libraries,
  view,
  problem,
  direction,
  bring,
  onLibrary,
  onNoProblem,
  onDirection,
}: {
  library: Location | undefined;
  libraries: readonly Location[];
  view: CitationsView | undefined;
  /** Only the works that state this open problem, and not the library. */
  problem: FromProblem | undefined;
  direction: Direction;
  bring: readonly MenuRow[];
  onLibrary(id: string): void;
  onNoProblem(): void;
  onDirection(direction: Direction): void;
}) {
  const { t } = useLingui();
  const all = view === undefined ? library?.sourceCount : view.asked + view.withoutDoi;
  const named = (location: Location, count: number | undefined) =>
    count === undefined
      ? nameOf(location)
      : t`${nameOf(location)} · ${plural(count, { one: "# work", other: "# works" })}`;
  const without = view?.withoutDoi ?? 0;
  const id = problem?.id;
  const label = library === undefined ? t`No library` : named(library, all);
  return (
    <div className="lit-mode">
      <div className="lit-works" hidden={problem === undefined}>
        <span className="chip chip-selected">
          <Trans>Works that state {id}</Trans>
        </span>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onNoProblem}>
          <Trans>Use all my works</Trans>
        </button>
      </div>
      <div className="lit-works" hidden={problem !== undefined}>
        <MenuButton
          className="btn"
          label={t`Library`}
          disabled={
            library === undefined ? t`The project has no library that can be read` : undefined
          }
          rows={libraries.map((location) => ({
            label: named(location, location.sourceCount),
            icon: "library",
            radio: "end",
            checked: location.id === library?.id,
            run: () => onLibrary(location.id),
          }))}
        >
          <Icon name="library" />
          {label} <Icon name="chevron-down" size="sm" />
        </MenuButton>
        <MenuButton className="btn btn-ghost" label={t`Use a .bib or PDFs…`} rows={bring}>
          <Icon name="upload" />
          <Trans>Use a .bib or PDFs…</Trans>
        </MenuButton>
      </div>
      <Segment<Direction>
        label={t`Direction`}
        values={[
          { value: "citations", label: t`Works that cite them` },
          { value: "references", label: t`Works they cite` },
          { value: "both", label: t`Both` },
        ]}
        value={direction}
        onChange={onDirection}
      />
      <p className="meta">
        {problem?.text}
        {problem === undefined &&
          view !== undefined &&
          all !== undefined &&
          (without === 0 ? (
            <Trans>Every work has a DOI and can be asked about.</Trans>
          ) : (
            <Trans>
              {without} of the {all} works have no DOI and cannot be asked about.
            </Trans>
          ))}
      </p>
    </div>
  );
}

const SHOWN = 5;
function LastSearches({
  recent,
  onOpen,
}: {
  recent: readonly Recent[];
  onOpen(item: Recent): void;
}) {
  const { t, i18n } = useLingui();
  const [all, setAll] = useState(false);
  const now = new Date();
  const shown = all ? recent : recent.slice(0, SHOWN);
  const total = recent.length;
  return (
    <>
      <h2 className="section-label">
        <Trans>Your last searches</Trans>
      </h2>
      {total === 0 ? (
        <p className="meta">
          <Trans>Every search is kept here with its results and what you decide.</Trans>
        </p>
      ) : (
        <ul className="lit-recent" id="lit-recent">
          {shown.map((item) => {
            const { found, toDecide } = item;
            return (
              <li key={`${item.shown.kind}:${item.shown.id}`}>
                <button type="button" className="recent" onClick={() => onOpen(item)}>
                  <Icon name="history" />
                  <span className="grow">
                    <b>{item.title}</b>
                    <span className="meta">
                      {dayWords(item.ts, now)} ·{" "}
                      <Trans>{found.toLocaleString(i18n.locale)} found</Trans>
                    </span>
                  </span>
                  {toDecide > 0 ? (
                    <span className="chip chip-selected">
                      <Trans>{toDecide.toLocaleString(i18n.locale)} to decide</Trans>
                    </span>
                  ) : (
                    <span className="meta">
                      <Trans>done</Trans>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {total > SHOWN && (
        <ShowMore
          expanded={all}
          controls="lit-recent"
          collapsedLabel={t`Show all ${total}`}
          expandedLabel={t`Show fewer`}
          onToggle={() => setAll(!all)}
        />
      )}
    </>
  );
}

/** "What do you want to find?": one question and three ways to start (ADR-0074 decision 1). */
export function Start({
  from,
  options,
  opened,
  providers,
  build,
  vocabulary,
  say,
  library,
  libraries,
  view,
  problem,
  bring,
  recent,
  cannotSearch,
  busy,
  children,
  onChange,
  onLibrary,
  onNoProblem,
  onSearch,
  onOpen,
}: {
  from: StartFrom;
  options: Options;
  /** The address asks for the options open. */
  opened: boolean;
  providers: readonly Provider[];
  build: Build;
  vocabulary: SearchVocabulary;
  /** What the builder says about the search as it is. */
  say: ReactNode;
  library: Location | undefined;
  libraries: readonly Location[];
  view: CitationsView | undefined;
  problem: FromProblem | undefined;
  bring: readonly MenuRow[];
  recent: readonly Recent[];
  /** Why *Search* cannot be pressed now; empty when what is missing is on screen. */
  cannotSearch: string | undefined;
  busy: boolean;
  /** A search that is running or was refused. */
  children?: ReactNode;
  onChange(change: Partial<Options>): void;
  onLibrary(id: string): void;
  onNoProblem(): void;
  onSearch(): void;
  onOpen(item: Recent): void;
}) {
  const { t } = useLingui();
  // Building a search shows everything it uses; the other ways keep it in one line.
  const [turned, setTurned] = useState<boolean>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each way to start opens as it is drawn
  useEffect(() => setTurned(undefined), [from, opened]);
  const open = turned ?? (opened || from === "build");
  const sources = providers.filter(
    ({ id, keyState }) => keyState !== "missing" && !options.without.has(id),
  ).length;
  const years =
    options.yearFrom === undefined && options.yearTo >= new Date().getFullYear()
      ? t`Any year`
      : yearsWords(options.yearFrom, options.yearTo);
  const hasModel = useHasModel();
  const { steps } = options;
  return (
    <section
      className={`lit-start${from === "build" ? " is-build" : ""}`}
      id="new-search"
      aria-label={t`New search`}
    >
      <h1>
        <Trans>What do you want to find?</Trans>
      </h1>
      <Segment<StartFrom>
        label={t`Start from`}
        values={[
          { value: "question", label: t`A question` },
          { value: "works", label: t`Works I have` },
          { value: "build", label: t`Build a search` },
        ]}
        value={from}
        onChange={(next) => {
          window.location.hash = discoverHref(next);
        }}
      />
      {from === "question" && (
        <div className="lit-mode">
          <NeedsModel>
            <Trans>You can begin from works you have, or build a search yourself.</Trans>
          </NeedsModel>
          {hasModel && (
            <>
              <textarea
                className="textarea"
                aria-label={t`Your question`}
                placeholder={t`For example: which fatigue models are used for bonded composite joints?`}
                rows={3}
                value={options.question}
                onChange={(event) => onChange({ question: event.currentTarget.value })}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                    return;
                  event.preventDefault();
                  if (cannotSearch === undefined && !busy) onSearch();
                }}
              />
              <p className="meta">
                <Trans>
                  The agent writes the searches, runs them and suggests which works are relevant.
                  You decide.
                </Trans>
              </p>
            </>
          )}
        </div>
      )}
      {from === "works" && (
        <FromWorks
          library={library}
          libraries={libraries}
          view={view}
          problem={problem}
          direction={options.direction}
          bring={bring}
          onLibrary={onLibrary}
          onNoProblem={onNoProblem}
          onDirection={(direction) => onChange({ direction })}
        />
      )}
      {from === "build" && (
        <div className="lit-mode">
          <p className="meta">
            <Trans>You write the search and it runs as you write it. No agent takes part.</Trans>
          </p>
          <Builder build={build} vocabulary={vocabulary} say={say} />
        </div>
      )}
      {(from !== "question" || hasModel) && (
        <>
          {open && (
            <SearchOptions
              from={from}
              options={options}
              providers={providers}
              onChange={onChange}
            />
          )}
          <div className="lit-go">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              id="opts-b"
              aria-expanded={open}
              aria-controls="opts"
              onClick={() => setTurned(!open)}
            >
              <Icon name="sliders" />
              <span id="opts-t">
                {years} ·{" "}
                {from === "works"
                  ? t`${plural(steps, { one: "# step", other: "# steps" })}`
                  : t`${plural(sources, { one: "# source", other: "# sources" })}`}
              </span>
              <Icon name="chevron-down" size="sm" />
            </button>
            <span className="grow" />
            {!busy && cannotSearch !== undefined && cannotSearch !== "" && (
              <span className="meta" id="go-why">
                {cannotSearch}
              </span>
            )}
            <button
              className="btn btn-primary"
              type="button"
              id="go"
              disabled={cannotSearch !== undefined || busy}
              aria-describedby={cannotSearch ? "go-why" : undefined}
              onClick={onSearch}
            >
              <Icon name="search" />
              <Trans>Search</Trans>
            </button>
          </div>
        </>
      )}
      {children}
      <LastSearches recent={recent} onOpen={onOpen} />
    </section>
  );
}

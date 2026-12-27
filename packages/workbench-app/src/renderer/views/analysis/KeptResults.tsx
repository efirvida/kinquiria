import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type MouseEvent, type ReactNode, useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { TableCells, TableFoot } from "../../ui/ComparedTable";
import { dayOf } from "../../ui/day";
import { FileIcon } from "../../ui/FileIcon";
import { Icon, type IconName } from "../../ui/Icon";
import { ProjectImage } from "../../ui/ProjectImage";
import { Tabs } from "../../ui/Tabs";
import { when } from "../../ui/when";
import { PlaceAgent } from "../agent/PlaceAgent";
import { duration } from "../notebook/runrecord";

type Read = Methods["results.check.read"]["result"];
type Check = NonNullable<Read["last"]>;
type Analysis = Check["analyses"][number];
type Result = Analysis["results"][number];
type Outcome = NonNullable<Result["outcome"]>;

/** What a run of everything would run, and how the last one went. */
function useKeptResults() {
  const check = useRequest("results.check.read", {});
  useEvent("results.check.changed", check.reload);
  // One of them was deleted.
  useEvent("files.changed", ({ paths }) => {
    if (paths.some((path) => path.startsWith(".kinquiria/"))) check.reload();
  });
  return check;
}

const OUTCOMES: readonly Outcome[] = ["same", "different", "absent"];
const LOOK: Record<Outcome, IconName> = { same: "check", different: "alert", absent: "x" };

function OutcomeWord({ of, count }: { of: Outcome; count?: number }) {
  return (
    <span className={`rc-word is-${of}`}>
      <Icon name={LOOK[of]} size="sm" />
      {of === "same" ? (
        <Trans context="a kept result">The same</Trans>
      ) : of === "different" ? (
        <Trans context="a kept result">Different</Trans>
      ) : (
        <Trans>Did not come out</Trans>
      )}
      {count !== undefined && `: ${count}`}
    </span>
  );
}

/** What was kept and what came out in its place: two pictures, or one table with what each value was. */
function Both({ result }: { result: Result }) {
  const { title, path, keptAt } = result;
  const { data, error } = useRequest("results.check.other", { path });
  if (data === undefined) return <p className="meta">{error ?? <Trans>Loading…</Trans>}</p>;
  const { table, picture } = data;
  if (table !== undefined)
    return (
      <>
        <TableCells title={title} table={table} className="rc-table" />
        <TableFoot table={table} apart={data.apart} className="meta" />
      </>
    );
  const day = dayOf(keptAt);
  return (
    <div className="rc-both">
      <figure>
        <figcaption className="meta">
          <Trans>Kept on {day}</Trans>
        </figcaption>
        <ProjectImage from="" src={encodeURI(path)} alt={title} />
      </figure>
      <figure>
        <figcaption className="meta">
          <Trans>Came out now</Trans>
        </figcaption>
        {picture !== undefined && (
          <img src={`data:${picture.mime};base64,${picture.base64}`} alt={title} />
        )}
      </figure>
    </div>
  );
}

function ResultRow({ result }: { result: Result }) {
  const { t, i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const { title, outcome, values, changed, most } = result;
  const said: string[] = [];
  if (outcome === "different" && values !== undefined && changed !== undefined) {
    const by = most?.toLocaleString(i18n.locale, {
      style: "percent",
      maximumSignificantDigits: 2,
    });
    said.push(
      by === undefined
        ? t`${changed} of ${values} values`
        : t`${changed} of ${values} values, by ${by} at most`,
    );
  }
  if (outcome !== undefined && outcome !== "same" && result.otherVersions === true)
    said.push(t`kept with other versions`);
  return (
    <li>
      <div className="rc-row">
        <Icon name={result.type === "table" ? "table" : "bar-chart"} />
        <span className="trunc" title={title}>
          {title}
        </span>
        <span className="rc-how">
          {outcome !== undefined && <OutcomeWord of={outcome} />}
          {said.length > 0 && <span className="meta">{said.join(" · ")}</span>}
        </span>
        {outcome === "different" && (
          <button
            className="btn btn-sm"
            type="button"
            aria-expanded={open}
            aria-label={t`See both: ${title}`}
            onClick={() => setOpen(!open)}
          >
            <Trans>See both</Trans>
          </button>
        )}
      </div>
      {open && <Both result={result} />}
    </li>
  );
}

function AnalysisPart({
  analysis,
  told,
  onOpen,
}: {
  analysis: Analysis;
  /** Whether it says how it is: before the first run there is nothing to say. */
  told: boolean;
  onOpen(path: string): void;
}) {
  const { t } = useLingui();
  const { path, state, seconds, cell, error, results } = analysis;
  const time = seconds === undefined ? "" : duration(seconds);
  const how = !told
    ? undefined
    : {
        waiting: t`waiting`,
        running: t`running`,
        ok: t`ran in ${time}`,
        failed: cell === undefined ? t`stopped with an error` : t`stopped at cell ${cell}`,
        missing: t`no longer in the project`,
        skipped: t`not run`,
      }[state];
  return (
    <section aria-label={path}>
      <div className="rc-head">
        <FileIcon name={path} />
        <h2>
          <a
            className="cite"
            href={HREF.notebook}
            onClick={(event: MouseEvent) => {
              event.preventDefault();
              onOpen(path);
            }}
          >
            {path}
          </a>
        </h2>
        {how !== undefined && <span className="meta">{how}</span>}
      </div>
      {error !== undefined && (
        <p className="gap rc-error">
          <Icon name="alert" />
          <code>{error}</code>
        </p>
      )}
      {results.length === 0 ? (
        <p className="meta">
          <Trans>Nothing of it is kept. It writes data that another one reads.</Trans>
        </p>
      ) : (
        <ul className="rc-rows">
          {results.map((result) => (
            <ResultRow key={result.id} result={result} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** How the last run went, in a sentence. */
function useSaid(last: Check | undefined, analyses: readonly Analysis[]): ReactNode {
  const { t } = useLingui();
  if (last === undefined) {
    const count = analyses.length;
    const results = analyses.reduce((sum, one) => sum + one.results.length, 0);
    const which = plural(count, {
      one: "the analysis",
      other: "the # analyses",
    });
    const kept = plural(results, { one: "your kept result", other: "your # kept results" });
    return t`Runs from the beginning ${which} behind ${kept}, and compares what comes out with what you kept. They run in a copy of the project: your files, notebooks and consoles do not change.`;
  }
  const all = last.analyses.length;
  const done = last.analyses.filter(
    ({ state }) => state === "ok" || state === "failed" || state === "missing",
  ).length;
  const at = when(last.at);
  const { environment, problem = "" } = last;
  const time = duration(last.seconds ?? 0);
  switch (last.state) {
    case "running":
      return t`Running, ${done} of ${all} done. You can go on with your work.`;
    case "stopped":
      return t`You stopped it ${at}, with ${done} of ${all} done.`;
    case "closed":
      return t`The application was closed while they ran, ${at}, with ${done} of ${all} done.`;
    case "failed":
      return t`It could not run ${at}. ${problem}`;
    case "done":
      return environment === undefined
        ? t`They ran ${at}, in ${time}.`
        : t`They ran ${at} in ${environment}, in ${time}.`;
  }
}

/** The results that are not compared, and why. */
function Left({ older, others }: Read["left"]) {
  if (older + others === 0) return null;
  return (
    <p className="meta">
      {older > 0 && (
        <Plural
          value={older}
          one="# result that a newer one replaced is not compared."
          other="# results that a newer one replaced are not compared."
        />
      )}
      {older > 0 && others > 0 && " "}
      {others > 0 && (
        <Plural
          value={others}
          one="# result that no analysis made is not compared."
          other="# results that no analysis made are not compared."
        />
      )}
    </p>
  );
}

function Page({
  read,
  onOpen,
  onAsked,
}: {
  read: Read;
  onOpen(path: string): void;
  onAsked(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [problem, setProblem] = useState<string>();
  const why = useId();
  const { last, reason } = read;
  const running = last?.state === "running";
  const analyses = last !== undefined && last.analyses.length > 0 ? last.analyses : read.analyses;
  const said = useSaid(last, analyses);
  const known = new Set(analyses.flatMap(({ results }) => results.map(({ id }) => id)));
  const since = read.analyses.flatMap(({ results }) => results).filter(({ id }) => !known.has(id));
  const outcomes = analyses.flatMap(({ results }) => results.map(({ outcome }) => outcome));
  const counted = OUTCOMES.map((of) => ({
    of,
    count: outcomes.filter((one) => one === of).length,
  })).filter(({ count }) => count > 0);
  const ask = async (method: "results.check.start" | "results.check.stop") => {
    setProblem(undefined);
    try {
      await bridge.request(method, {});
      onAsked();
    } catch (failure) {
      setProblem(messageOf(failure));
    }
  };
  const empty = analyses.length === 0;
  const blocked = !running && !empty && reason !== undefined;
  return (
    <div className="env-scroll">
      <header className="env-head">
        <div className="grow">
          <div className="env-title-row">
            <h1>
              <Trans>Kept results</Trans>
            </h1>
          </div>
          <p className="meta" role="status">
            {empty
              ? t`Nothing to run yet. Keep a figure or a table that a script or a notebook makes, and here you can run it again and compare.`
              : said}
          </p>
        </div>
        {running ? (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void ask("results.check.stop")}
          >
            <Trans>Stop</Trans>
          </button>
        ) : (
          !empty && (
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={blocked || read.analyses.length === 0}
              aria-describedby={blocked ? why : undefined}
              onClick={() => void ask("results.check.start")}
            >
              <Icon name="play" />
              {last === undefined ? <Trans>Run</Trans> : <Trans>Run again</Trans>}
            </button>
          )
        )}
      </header>
      <div className="rc-list">
        {blocked && (
          <div className="notice" id={why}>
            <Icon name="alert" />
            <p>
              <Trans>There is no environment they can run in.</Trans>{" "}
              <a className="cite" href={HREF.environments}>
                <Trans>Manage environments</Trans>
              </a>
            </p>
          </div>
        )}
        {problem !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {problem}
          </p>
        )}
        {counted.length > 0 && (
          <p className="rc-sum">
            {counted.map(({ of, count }) => (
              <OutcomeWord key={of} of={of} count={count} />
            ))}
          </p>
        )}
        {analyses.map((analysis) => (
          <AnalysisPart
            // What came out is of one run: another one is shown closed.
            key={`${analysis.path} ${last?.at ?? ""}`}
            analysis={analysis}
            told={last !== undefined}
            onOpen={onOpen}
          />
        ))}
        {!running && since.length > 0 && (
          <p className="meta">
            <Plural
              value={since.length}
              one="# result was kept after this run."
              other="# results were kept after this run."
            />
          </p>
        )}
        <Left {...read.left} />
      </div>
    </div>
  );
}

/** The kept results (analysis-results.html): what made them runs from the beginning in a copy, and what comes out is beside what was kept. */
export function KeptResults({ onOpen }: { onOpen(path: string): void }) {
  const { t } = useLingui();
  const check = useKeptResults();
  return (
    <>
      <main className="main an-main" aria-label={t`Kept results`}>
        {check.data === undefined ? (
          <p className="empty">{check.error ?? <Trans>Loading…</Trans>}</p>
        ) : (
          <Page read={check.data} onOpen={onOpen} onAsked={check.reload} />
        )}
      </main>
      <aside className="dock an-dock" aria-label={t`Dock`}>
        <Tabs<"agent">
          prefix="dock"
          label={t`Dock panels`}
          tabs={[{ id: "agent", label: t`Agent`, icon: "sparkle" }]}
          selected="agent"
          onSelect={() => undefined}
        />
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-dock-agent"
          aria-labelledby="tab-dock-agent"
        >
          <PlaceAgent
            placeholder={t`Ask about this run`}
            about={t`The last run of everything`}
            subject="About the last run of the kept results"
          />
        </div>
      </aside>
    </>
  );
}

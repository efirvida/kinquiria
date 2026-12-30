import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  OPEN_PROBLEMS,
  PROBLEMS_OF,
  PROPOSED_PROBLEMS,
  type ProofPlace,
  takePendingClaim,
  takePendingProof,
} from "../../route";
import { useLooking } from "../../shell/looking";
import { AgentLink } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { NoteDialog } from "../../ui/NoteDialog";
import { useDockDefault } from "../../ui/panels";
import {
  CompareProof,
  EditClaim,
  RecordCheck,
  RecordSearch,
  RetractSource,
  SaveView,
} from "./ClaimDialogs";
import { ClaimPanel } from "./ClaimPanel";
import { ClaimsTable } from "./ClaimsTable";
import { ClaimsToolbar, type Columns } from "./ClaimsToolbar";
import { Damage } from "./Damage";
import { type DockTab, LedgerDock } from "./LedgerDock";
import { LedgerSidePanel, type Shown } from "./LedgerSidePanel";
import { LedgerSummary } from "./LedgerSummary";
import {
  type ClaimDetail,
  type Filters,
  filtered,
  NO_FILTERS,
  readViews,
  type SavedView,
  type SortId,
  scopesOf,
  sorted,
  storeViews,
} from "./ledger-model";
import { EditProblem } from "./ProblemDialogs";
import { Problems } from "./Problems";
import type { Problem } from "./problems-model";
import { RecordsTable } from "./RecordsTable";
import { StudyPlan } from "./StudyPlan";
import { type PlanAnswers, planStanding } from "./study-plan-model";

/** The theme whose open problems another view asks for; empty when it asks for something else. */
const themeOf = (opened: string | undefined): string =>
  opened?.startsWith(PROBLEMS_OF) === true ? opened.slice(PROBLEMS_OF.length) : "";

/** The list that what another view asks for is in: a claim, an open problem (`P-001`), or what the agent proposed. */
const listOf = (opened: string | undefined): Shown =>
  opened === PROPOSED_PROBLEMS
    ? { problems: "proposed" }
    : opened === OPEN_PROBLEMS || opened?.startsWith("P-") === true || themeOf(opened) !== ""
      ? { problems: "kept" }
      : { part: "all" };

type Asked =
  | {
      readonly kind: "edit";
      readonly claim?: ClaimDetail;
      readonly proof?: ProofPlace;
      /** It opens at its evidence. */
      readonly adding?: true;
    }
  | { readonly kind: "compare"; readonly evidence: string }
  | { readonly kind: "check" | "searched"; readonly id: string }
  | { readonly kind: "note"; readonly claim: ClaimDetail }
  | { readonly kind: "retract"; readonly ref: string }
  | { readonly kind: "save" }
  | { readonly kind: "problem"; readonly problem?: Problem; readonly adding?: boolean };

/**
 * Claims (ledger.html): the sentences the person wants to defend, with the evidence for and against each one and the
 * state of its four checks, never one score (ADR-0001). What the person writes here goes into the record with their name.
 */
export function LedgerShell() {
  const { t } = useLingui();
  // ledger.html draws its dock 380 px wide.
  useDockDefault(380);
  const bridge = useBridge();
  const { data, error, reload } = useRequest("ledger.claims", {});
  const records = useRequest("ledger.records", {});
  const problems = useRequest("problems.list", {});
  const plan = useRequest("plan.read", {});
  const [planWritten, setPlanWritten] = useState<PlanAnswers>();
  // A note on a passage leads here with what rests on it: a claim, or an open problem (`P-001`).
  const [opened] = useState(takePendingClaim);
  const [selected, setSelected] = useState(opened);
  const [problem, setProblem] = useState(opened);
  /** A problem that another view asked for: which list it is in is known when they are read. */
  const [sought, setSought] = useState(opened);
  const [theme, setTheme] = useState(() => themeOf(opened));
  const known = data?.claims.some(({ id }) => id === selected) === true;
  const detail = useRequest(
    "ledger.claim",
    known && selected !== undefined ? { id: selected } : null,
  );
  useEvent("ledger.changed", () => {
    reload();
    records.reload();
    problems.reload();
    plan.reload();
    detail.reload();
  });
  const project = useRequest("app.info", {}).data?.projectName;
  const [kept, setKept] = useState<readonly SavedView[]>();
  const views = kept ?? (project === undefined ? [] : readViews(project));
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [shown, setShown] = useState<Shown>(() => listOf(opened));
  const [sort, setSort] = useState<SortId>("id");
  const [columns, setColumns] = useState<Columns>({ last: false, version: false });
  const [dock, setDock] = useState<DockTab>("claim");
  const [asked, setAsked] = useState<Asked | undefined>(() => {
    const proof = takePendingProof();
    return proof && { kind: "edit", proof };
  });
  const [said, setSaid] = useState<string>();
  const [settling, setSettling] = useState(false);
  const [failure, setFailure] = useState<string>();

  const claims = data?.claims ?? [];
  const rows = sorted(filtered(claims, filters), sort);
  const listed = "records" in shown ? shown.records : undefined;
  // The answer about the last claim stays on screen until the one about this claim arrives.
  const claim = known && detail.data?.id === selected ? detail.data : undefined;
  useLooking(claim === undefined ? {} : { ids: [claim.id] });
  const close = () => setAsked(undefined);
  /** The claims are what is on the page, or what they rest on. */
  const listing = !("problems" in shown || "plan" in shown);
  // Claims may be the page that is open when something of it is asked for.
  useEffect(() => {
    const onClaim = () => {
      const id = takePendingClaim();
      if (id === undefined) return;
      setSelected(id);
      setProblem(id);
      setSought(id);
      setTheme(themeOf(id));
      setFilters(NO_FILTERS);
      setShown(listOf(id));
      setDock("claim");
    };
    window.addEventListener("kinquiria-claim", onClaim);
    return () => window.removeEventListener("kinquiria-claim", onClaim);
  }, []);
  const isProposed = problems.data?.problems.find(({ id }) => id === sought)?.proposed;
  useEffect(() => {
    if (isProposed === undefined) return;
    if (isProposed) setShown({ problems: "proposed" });
    setSought(undefined);
  }, [isProposed]);
  const show = (next: Shown) => {
    setShown(next);
    if ("part" in next) setFilters({ ...filters, view: next.part });
    const view = "saved" in next ? views.find(({ name }) => name === next.saved) : undefined;
    if (view !== undefined) {
      setFilters(view.filters);
      setSort(view.sort);
    }
  };
  const clear = () => {
    setFilters(NO_FILTERS);
    setShown({ part: "all" });
  };
  const settle = async (id: string, keep: boolean) => {
    setSettling(true);
    setFailure(undefined);
    try {
      await bridge.request("ledger.claim.settle", { id, keep });
      setSaid(
        keep
          ? t`Kept as a new version of ${id}. Its checks have to be done again.`
          : t`The recorded text of ${id} is back.`,
      );
    } catch (refusal) {
      setFailure(messageOf(refusal));
    }
    setSettling(false);
  };
  const retracting =
    asked?.kind === "retract"
      ? records.data?.sources.find(({ ref }) => ref === asked.ref)
      : undefined;
  const windows = (
    <>
      {asked?.kind === "edit" && (
        <EditClaim
          claim={asked.claim}
          proof={asked.proof}
          adding={asked.adding === true}
          plan={plan.data}
          onCancel={close}
          onDone={(id) => {
            setSelected(id);
            if (asked.claim === undefined || !listing) clear();
            close();
          }}
        />
      )}
      {asked?.kind === "compare" && claim !== undefined && (
        <CompareProof claim={claim} evidence={asked.evidence} onCancel={close} onDone={close} />
      )}
      {asked?.kind === "check" && <RecordCheck id={asked.id} onCancel={close} onDone={close} />}
      {asked?.kind === "searched" && <RecordSearch id={asked.id} onCancel={close} onDone={close} />}
      {retracting !== undefined && (
        <RetractSource
          source={retracting}
          claims={claims}
          onCancel={close}
          onDone={() => {
            setSaid(t`${retracting.name} is marked as retracted.`);
            close();
          }}
        />
      )}
      {asked?.kind === "save" && project !== undefined && (
        <SaveView
          suggested={t`My view`}
          onCancel={close}
          onSave={(name) => {
            const next = [...views.filter((view) => view.name !== name), { name, filters, sort }];
            setKept(next);
            storeViews(project, next);
            close();
          }}
        />
      )}
      {asked?.kind === "note" && (
        <NoteDialog
          suggested={asked.claim.text}
          about={t`About claim ${asked.claim.id}`}
          create={async ({ title, text, tags }) => {
            const { path } = await bridge.request("references.create", {
              from: "notebook",
              title,
              text: [text, `[[${asked.claim.id}]]`].filter(Boolean).join("\n\n"),
              tags,
            });
            return { path };
          }}
          onCancel={close}
          onMade={({ title }) => {
            setSaid(t`Added to Notes: ${title}.`);
            close();
          }}
        />
      )}
      {asked?.kind === "problem" && (
        <EditProblem
          problem={asked.problem}
          adding={asked.adding === true}
          onCancel={close}
          onDone={(id) => {
            setProblem(id);
            if (asked.problem === undefined) setShown({ problems: "kept" });
            close();
          }}
        />
      )}
    </>
  );
  const side = (
    <LedgerSidePanel
      claims={claims}
      records={records.data}
      views={views}
      problems={problems.data?.problems ?? []}
      plan={planStanding(plan.data, planWritten)}
      shown={shown}
      onShow={show}
      onNew={() => setAsked({ kind: "edit" })}
      onNewProblem={() => setAsked({ kind: "problem" })}
    />
  );
  if ("plan" in shown)
    return (
      <>
        {side}
        <StudyPlan
          plan={plan.data}
          failure={plan.error}
          written={planWritten}
          onWritten={setPlanWritten}
          onOpenClaim={(id) => {
            setSelected(id);
            setDock("claim");
            clear();
          }}
        />
        {windows}
      </>
    );
  if ("problems" in shown)
    return (
      <>
        {side}
        <Problems
          part={shown.problems}
          list={problems.data}
          failure={problems.error}
          selected={problem}
          onSelect={setProblem}
          theme={theme}
          onTheme={setTheme}
          onNew={() => setAsked({ kind: "problem" })}
          onEdit={(edited, adding) => setAsked({ kind: "problem", problem: edited, adding })}
        />
        {windows}
      </>
    );
  return (
    <>
      {side}
      <main className="main lg-main" aria-label={t`Claims`}>
        <h1 className="sr-only">{t`Claims`}</h1>
        <ClaimsToolbar
          filters={filters}
          scopes={scopesOf(claims)}
          sort={sort}
          columns={columns}
          count={listed === undefined ? rows.length : (records.data?.[listed].length ?? 0)}
          records={listed !== undefined}
          onFilters={setFilters}
          onClear={clear}
          onSort={setSort}
          onColumns={setColumns}
          onSave={() => setAsked({ kind: "save" })}
        />
        {data?.damaged.map((damaged) => (
          <Damage
            key={damaged.id}
            damaged={damaged}
            busy={settling}
            onSettle={(keep) => void settle(damaged.id, keep)}
          />
        ))}
        {(failure ?? error) !== undefined && <Failure>{failure ?? error}</Failure>}
        {data?.truncated === true && (
          <p className="notice">
            <Icon name="info" />
            {t`Only the first ${claims.length} claims are listed.`}
          </p>
        )}
        {said !== undefined && (
          <p className="saved-line lg-fixed" role="status">
            <Icon name="check-circle" />
            <span>{said}</span>
          </p>
        )}
        <section
          className="table-scroll lg-table"
          aria-label={t`Claims`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
          tabIndex={0}
        >
          {data === undefined ? (
            error === undefined && <p className="empty">{t`Loading…`}</p>
          ) : listed !== undefined ? (
            records.data !== undefined && (
              <RecordsTable
                kind={listed}
                records={records.data}
                statementOf={(id) => claims.find((one) => one.id === id)?.text}
                onOpen={(id) => {
                  setSelected(id);
                  setDock("claim");
                }}
                onRetract={({ ref }) => setAsked({ kind: "retract", ref })}
              />
            )
          ) : claims.length === 0 ? (
            <div className="lg-empty">
              <h2>{t`No claims yet`}</h2>
              <p>
                {t`A claim is one sentence you want to defend, with the passages for and against it.`}
              </p>
              <p className="lg-empty-acts">
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => setAsked({ kind: "edit" })}
                >
                  {t`New claim`}
                </button>
                <AgentLink className="btn" href="#/agent">
                  <Icon name="sparkle" className="ico-agent" />
                  {t`Ask the agent to draft some`}
                </AgentLink>
              </p>
            </div>
          ) : (
            <>
              <ClaimsTable
                rows={rows}
                selected={selected}
                columns={columns}
                onSelect={(id) => {
                  setSelected(id);
                  setDock("claim");
                }}
              />
              {rows.length === 0 && (
                <div className="lg-empty">
                  <p>{t`No claim matches these filters.`}</p>
                  <button className="btn btn-sm" type="button" onClick={clear}>
                    {t`Clear filters`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        {data !== undefined && claims.length > 0 && <LedgerSummary counts={data.counts} />}
      </main>
      <LedgerDock
        name={t`Claim`}
        about={claim?.id ?? t`your claims`}
        context={claim === undefined ? undefined : `About claim ${claim.id}: "${claim.text}"`}
        hint={t`Ask me about this claim: what supports it, what contradicts it, or what is still missing.`}
        shown={dock}
        onShow={setDock}
      >
        {claim !== undefined ? (
          <ClaimPanel
            key={claim.id}
            claim={claim}
            onEdit={() => setAsked({ kind: "edit", claim })}
            onEvidence={() => setAsked({ kind: "edit", claim, adding: true })}
            onCompare={(evidence) => setAsked({ kind: "compare", evidence })}
            onCheck={() => setAsked({ kind: "check", id: claim.id })}
            onSearched={() => setAsked({ kind: "searched", id: claim.id })}
            onNote={() => setAsked({ kind: "note", claim })}
            onRetract={(ref) => setAsked({ kind: "retract", ref })}
            onSay={setSaid}
            onPlan={() => show({ plan: true })}
          />
        ) : (
          !known && (
            <p className="lg-nothing">{t`Select a claim to see its evidence and its checks.`}</p>
          )
        )}
      </LedgerDock>
      {windows}
    </>
  );
}

import { type Ref, useEffect, useImperativeHandle, useState, useSyncExternalStore } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { takePendingBuild } from "../../route";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { panelId, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import { unavailable } from "../../ui/Unavailable";
import type { Location } from "../library/types";
import { AskMode } from "./AskMode";
import { BuildMode } from "./BuildMode";
import { CitationsMode } from "./CitationsMode";
import { publishCitations } from "./citations-store";
import { Notice } from "./controls";
import { ProgressStrip } from "./Progress";
import { ProviderStatus, ResultSummary, Results } from "./SearchResults";
import { DestinationChoice, SourcesMode } from "./SourcesMode";
import type { Found } from "./types";
import { useBuild } from "./useBuild";
import { useCitations } from "./useCitations";
import { useOperation } from "./useOperation";
import { useSearchProgress } from "./useSearchProgress";
import { useSources } from "./useSources";

type Mode = "ask" | "sources" | "build" | "citations";
const MODES: readonly TabSpec<Mode>[] = [
  { id: "ask", label: "Ask the agent", icon: "sparkle", hint: "Your research question" },
  { id: "sources", label: "From sources", icon: "network", hint: "Sources you already have" },
  { id: "build", label: "Build the query", icon: "search", hint: "Keywords and concepts" },
  { id: "citations", label: "Citations", icon: "quote", hint: "Citing your articles" },
];
export interface DiscoverHandle {
  loadQuery(runId: string, n: number): Promise<boolean>;
  runSaved(id: string): Promise<void>;
  judge(key: string, verdict: "relevant" | "not_relevant" | "unclear"): Promise<void>;
  importWork(key: string): Promise<void>;
  /** Starts an agent task that assesses one work again with its abstract. */
  reassess(key: string): Promise<void>;
}
const subscribeHash = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/** Discover owns server data; its parent owns selection so the next task can mount a sibling dock. */
export function DiscoverContainer({
  path,
  selected,
  onSelect,
  onWorksChange,
  onBusyChange,
  onOpenDetails,
  onSession,
  ref,
}: {
  path: readonly Location[];
  selected: string | undefined;
  onSelect(key: string): void;
  onWorksChange(works: readonly Found[]): void;
  onBusyChange?(keys: ReadonlySet<string>): void;
  onOpenDetails?(): void;
  onSession?(id: string): void;
  ref?: Ref<DiscoverHandle>;
}) {
  // discover.html draws the dock 380 px wide, as the Files mockups do, unless the person has dragged it.
  useDockDefault(380);
  const bridge = useBridge();
  // A keyword, a term or a theme that asks for its literature opens the builder with itself in it.
  const [asked] = useState(takePendingBuild);
  const [mode, setMode] = useState<Mode>(asked === undefined ? "ask" : "build");
  const operations = useOperation();
  const sources = useSources(path, operations);
  const build = useBuild(
    path,
    operations,
    sources.destination || undefined,
    mode === "build",
    asked,
  );
  const runs = useRequest("discover.runs", {});
  const agentStatus = useRequest("agent.status", {});
  useEvent("providers.changed", agentStatus.reload);
  const refreshRuns = () => runs.reload();
  useEvent("discover.changed", refreshRuns);
  useEvent("agent.state", refreshRuns);
  const sorted = runs.data?.runs.slice().sort((a, b) => b.ts.localeCompare(a.ts)) ?? [];
  const lastAgent = sorted.find((run) => run.origin === "agent");
  const search = build.search.state === "done" ? build.search.result : undefined;
  const runId = mode === "ask" ? lastAgent?.id : (search?.runId ?? sorted[0]?.id);
  const detail = useRequest("discover.run", runId ? { runId } : null);
  useEvent("discover.changed", detail.reload);
  useEvent("agent.state", detail.reload);
  useSearchProgress(() => {
    refreshRuns();
    detail.reload();
  });
  const citations = useCitations(sources.destination, mode === "citations");
  const works =
    mode === "citations"
      ? (citations.data?.works ?? [])
      : mode === "sources"
        ? sources.candidates
        : mode === "build" && search?.status === "offline"
          ? search.results
          : detail.data && detail.data.run.id === runId
            ? detail.data.results
            : (search?.results ?? []);
  const hidden =
    mode === "citations"
      ? []
      : mode === "sources"
        ? sources.hidden
        : mode === "build" && search?.status === "offline"
          ? search.hidden
          : detail.data && detail.data.run.id === runId
            ? detail.data.hidden
            : (search?.hidden ?? []);
  const [showHidden, setShowHidden] = useState(false);
  const citationsView = citations.data;
  useEffect(() => {
    publishCitations({ active: mode === "citations", view: citationsView });
  }, [mode, citationsView]);
  useEffect(() => () => publishCitations({ active: false, view: undefined }), []);
  // Stable server arrays avoid publishing a fresh empty selection on every render.
  const worksKey = JSON.stringify(works);
  // biome-ignore lint/correctness/useExhaustiveDependencies: serialized server data is the equality boundary
  useEffect(() => {
    onWorksChange(works);
  }, [worksKey, onWorksChange]);
  useEffect(() => {
    const first = works[0];
    if (first && !works.some((work) => work.key === selected)) onSelect(first.key);
  }, [works, selected, onSelect]);
  const loadQuery = async (id: string, n: number) => {
    const loaded = await build.loadQuery(id, n);
    // A refusal is shown in the builder's existing notice without changing any builder state.
    setMode("build");
    return loaded;
  };
  // The agent screens the candidates of the shown expansion; the person's question is the last agent run's.
  const agentReason =
    agentStatus.data?.available === false
      ? (agentStatus.data.reason ?? "No agent is connected.")
      : undefined;
  const screenExpansion = async () => {
    const expansionId = sources.expansion?.id;
    const question = lastAgent?.question ?? sorted[0]?.question;
    if (!expansionId) {
      setError("There is no expansion to screen yet: expand from your sources first.");
      return;
    }
    if (!question) {
      setError("The research question of this project is not known: ask the agent first.");
      return;
    }
    setError(undefined);
    try {
      const result = await bridge.request("discover.screenExpansion", { expansionId, question });
      onSession?.(result.sessionId);
      onOpenDetails?.();
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  useImperativeHandle(ref, () => ({
    loadQuery,
    runSaved: async (id) => {
      // The strip is drawn under the builder (discover.html #progress-saved), so the builder is shown while it runs.
      setMode("build");
      await build.runSaved(id);
    },
    judge: async (key, verdict) => {
      setError(undefined);
      try {
        await bridge.request("discover.judge", { keys: [key], verdict });
        detail.reload();
        sources.reloadExpansion();
        runs.reload();
      } catch (failure) {
        setError(messageOf(failure));
      }
    },
    reassess: async (key) => {
      const question = detail.data?.run.question ?? lastAgent?.question;
      if (!question) {
        setError("The research question of this result is not known: ask the agent again.");
        return;
      }
      setError(undefined);
      try {
        const result = await bridge.request("discover.reassess", { key, question });
        onSession?.(result.sessionId);
        onOpenDetails?.();
      } catch (failure) {
        setError(messageOf(failure));
      }
    },
    importWork: async (key) => {
      const work = works.find((candidate) => candidate.key === key);
      if (work) await action(work, false);
    },
  }));
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash);
  const [loadHash, setLoadHash] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: hash loading must not repeat when builder edits recreate loadQuery
  useEffect(() => {
    const state = hash.replace(/^#\/discover\/?/, "");
    if (state === "sources" || state === "build" || state === "ask" || state === "citations")
      setMode(state);
    if (/^build-\d+$/.test(state) && lastAgent && loadHash !== hash) {
      setLoadHash(hash);
      void loadQuery(lastAgent.id, Number(state.slice(6)));
    }
    // The run id, not polling refreshes, determines which plan a hash loads.
  }, [hash, lastAgent?.id, loadHash]);
  // Several works can be at work at once: a person may click through a list; the server queues them.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);
  const [error, setError] = useState<string>();
  const action = async (work: Found, skip: boolean) => {
    if (busy.has(work.key)) return;
    setBusy((current) => new Set(current).add(work.key));
    setError(undefined);
    try {
      if (skip)
        await bridge.request("discover.judge", { keys: [work.key], verdict: "not_relevant" });
      else if (mode === "sources" && sources.expansion)
        await bridge.request("discover.accept", {
          expansionId: sources.expansion.id,
          key: work.key,
          libraryId: sources.destination,
        });
      else {
        const result = await bridge.request("discover.import", {
          keys: [work.key],
          libraryId: sources.destination,
        });
        if (result.problems.length) setError(result.problems.join(" · "));
      }
      detail.reload();
      sources.reloadExpansion();
      runs.reload();
      citations.reload();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(work.key);
        return next;
      });
    }
  };
  return (
    <div className="disc">
      <Tabs<Mode>
        look="modes"
        prefix="mode"
        label="How to search"
        tabs={MODES}
        selected={mode}
        onSelect={setMode}
      />
      {MODES.map((tab) => (
        <div
          key={tab.id}
          id={panelId("mode", tab.id)}
          role="tabpanel"
          aria-labelledby={tabId("mode", tab.id)}
          hidden={mode !== tab.id || tab.id === "citations"}
        >
          {tab.id === "ask" && (
            <AskMode
              onSession={onSession}
              active={mode === "ask"}
              providers={build.providers}
              lastRun={lastAgent}
              onOpenDetails={onOpenDetails}
              optionsHash={hash.endsWith("/options")}
            />
          )}
          {tab.id === "sources" && <SourcesMode sources={sources} />}
          {tab.id === "build" && (
            <BuildMode
              build={build}
              onBack={() => {
                setMode("ask");
                onOpenDetails?.();
              }}
            />
          )}
        </div>
      ))}
      {mode === "citations" && (
        <CitationsMode
          citations={citations}
          works={works}
          selected={selected}
          onSelect={onSelect}
          onImport={(work) => void action(work, false)}
          busy={busy}
          destination={sources.destination}
          error={<Notice error={error ?? runs.error ?? citations.error} />}
        />
      )}
      <ProgressStrip operations={operations} />
      <div id={mode === "sources" ? "res-sources" : "res-main"} hidden={mode === "citations"}>
        <div className="res-bar" role="status">
          <span className="res-line">
            <span>
              <ResultSummary
                works={works}
                sources={mode === "sources"}
                seeds={sources.expansion?.seeds ?? sources.seeds}
              />
              {hidden.length > 0 && (
                <>
                  {" · "}
                  <span className="res-hidden">
                    <b>{hidden.length}</b> hidden, {hidden.length === 1 ? "its" : "their"} DOI does
                    not exist{" "}
                    <button
                      className="btn btn-ghost btn-sm lnk"
                      type="button"
                      id="show-hidden"
                      aria-pressed={showHidden}
                      onClick={() => setShowHidden(!showHidden)}
                    >
                      {showHidden ? "Hide" : "Show"}
                    </button>
                  </span>
                </>
              )}
            </span>
            {mode === "sources" ? (
              <button
                className="btn btn-ghost btn-sm btn-ask"
                type="button"
                {...(agentReason ? unavailable(`Agent unavailable: ${agentReason}`) : {})}
                onClick={() => {
                  if (!agentReason) void screenExpansion();
                }}
              >
                <Icon name="sparkle" />
                Ask the agent to screen
              </button>
            ) : (
              sources.destinations.length > 1 && <DestinationChoice sources={sources} />
            )}
          </span>
          <span className="res-line is-note">
            <Icon name={mode === "sources" ? "info" : "sparkle"} />
            <span>
              {mode === "sources"
                ? "Reaching a candidate is not relevance; only accepted candidates seed the next round."
                : "Agent judgments are proposals. Nothing is imported until you choose."}
            </span>
          </span>
        </div>
        <Notice
          error={
            error ??
            runs.error ??
            detail.error ??
            (build.search.state === "failed" ? build.search.error : undefined)
          }
        />
        {mode === "build" && search?.status === "offline" && (
          <p className="notice">
            <Icon name="link-off" />
            <span>
              <strong>Offline: no network grant</strong>. No provider was asked; each reports why.
            </span>
          </p>
        )}
        <Results
          hidden={hidden}
          showHidden={showHidden}
          works={works}
          selected={selected}
          onSelect={onSelect}
          onImport={(work) => void action(work, false)}
          onSkip={(work) => void action(work, true)}
          busy={busy}
          sources={mode === "sources"}
          destination={sources.destination}
          providerNames={new Map(build.providers.map((provider) => [provider.id, provider.name]))}
        />
        {mode === "build" && search && (
          <ProviderStatus outcomes={search.perProvider} providers={build.providers} />
        )}
      </div>
    </div>
  );
}

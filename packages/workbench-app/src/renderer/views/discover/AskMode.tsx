import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { relativeTime } from "../../ui/relativeTime";
import { unavailable } from "../../ui/Unavailable";
import { Notice, Providers, usePopover, Years } from "./controls";
import type { Provider } from "./types";

type Run = Methods["discover.runs"]["result"]["runs"][number];
export function AskMode({
  providers,
  lastRun,
  onOpenDetails,
  onSession,
  active,
  optionsHash,
}: {
  providers: readonly Provider[];
  lastRun: Run | undefined;
  onOpenDetails: (() => void) | undefined;
  onSession: ((id: string) => void) | undefined;
  active: boolean;
  optionsHash: boolean;
}) {
  const bridge = useBridge();
  const status = useRequest("agent.status", {});
  useEvent("providers.changed", status.reload);
  const [question, setQuestion] = useState("");
  const questionEdited = useRef(false);
  useEffect(() => {
    if (!questionEdited.current && lastRun?.question) setQuestion(lastRun.question);
  }, [lastRun?.question]);
  const [yearFrom, setYearFrom] = useState(2015);
  const [yearTo, setYearTo] = useState(new Date().getFullYear());
  const [concepts, setConcepts] = useState(true);
  // Empty screens every work; a number caps how many the independent judges read.
  const [screenLimit, setScreenLimit] = useState("");
  // What makes a work relevant or not, for this session's screening (at most 1000 characters each).
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set(["arxiv"]));
  const [error, setError] = useState<string>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pop = usePopover();
  useEffect(() => {
    pop.setOpen(active && optionsHash);
  }, [active, optionsHash, pop.setOpen]);
  useEffect(() => {
    if (status.data?.available) setRefused(undefined);
  }, [status.data]);
  const selected = providers.filter((p) => !left.has(p.id));
  const keyed = selected.filter((p) => p.keyState !== "missing");
  const reason =
    refused ??
    (status.data?.available === false
      ? (status.data.reason ?? "No agent is connected.")
      : undefined);
  const toggle = (id: string, on: boolean) =>
    setLeft((known) => {
      const next = new Set(known);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  const ask = async () => {
    if (reason || busy || !question.trim()) return;
    if (yearFrom > yearTo) {
      setError("The From year must not be after the To year.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await bridge.request("discover.ask", {
        question: question.trim(),
        yearFrom,
        yearTo,
        providers: keyed.map((p) => p.id),
        concepts,
        ...(Number(screenLimit) > 0 ? { screenLimit: Number(screenLimit) } : {}),
        ...(include.trim() ? { include: include.trim() } : {}),
        ...(exclude.trim() ? { exclude: exclude.trim() } : {}),
      });
      onSession?.(result.sessionId);
      onOpenDetails?.();
    } catch (failure) {
      const message = messageOf(failure);
      if (refusalOf(failure).code === "agent_unavailable") setRefused(message);
      setError(message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section className="ask" aria-label="Ask the agent">
        <label className="field-label" htmlFor="ask-question">
          Your research question
        </label>
        <textarea
          className="textarea"
          id="ask-question"
          rows={2}
          value={question}
          onChange={(e) => {
            questionEdited.current = true;
            setQuestion(e.target.value);
          }}
        />
        <div className="ask-go">
          <span className="grow" />
          <div className="opt-wrap" ref={pop.root}>
            <button
              className="btn"
              type="button"
              id="opt-button"
              ref={pop.button}
              aria-haspopup="true"
              aria-expanded={pop.open}
              aria-controls="opt-pop"
              onClick={() => pop.setOpen(!pop.open)}
            >
              <Icon name="sliders" />
              Options
              <Icon name="chevron-down" size="sm" />
            </button>
            {/* biome-ignore lint/a11y/useSemanticElements: retain the mockup's popover group markup */}
            <div
              className="pop"
              id="opt-pop"
              role="group"
              aria-label="Search options"
              hidden={!pop.open}
            >
              <div className="pop-row">
                <Years
                  prefix="a"
                  from={yearFrom}
                  to={yearTo}
                  onFrom={setYearFrom}
                  onTo={setYearTo}
                />
              </div>
              <div className="pop-row">
                <label className="field-label" htmlFor="a-screen">
                  Screen up to
                </label>
                <input
                  className="input num"
                  id="a-screen"
                  inputMode="numeric"
                  placeholder="all"
                  value={screenLimit}
                  onChange={(e) => setScreenLimit(e.target.value.replace(/\D/g, "").slice(0, 4))}
                />
                <span className="muted">works</span>
              </div>
              <div className="pop-row is-col">
                <span className="field-label">Providers</span>
                <Providers providers={providers} selected={selected} toggle={toggle} ask />
              </div>
              <div className="pop-row is-col">
                <label className="field-label" htmlFor="a-include">
                  Include
                </label>
                <textarea
                  className="textarea"
                  id="a-include"
                  rows={2}
                  maxLength={1000}
                  aria-describedby="a-include-h"
                  value={include}
                  onChange={(e) => setInclude(e.target.value)}
                />
                <p className="meta" id="a-include-h">
                  What a work must be about to count as relevant. The agent screens with it. Up to
                  1000 characters.
                </p>
              </div>
              <div className="pop-row is-col">
                <label className="field-label" htmlFor="a-exclude">
                  Exclude
                </label>
                <textarea
                  className="textarea"
                  id="a-exclude"
                  rows={2}
                  maxLength={1000}
                  aria-describedby="a-exclude-h"
                  value={exclude}
                  onChange={(e) => setExclude(e.target.value)}
                />
                <p className="meta" id="a-exclude-h">
                  What makes a work not relevant, even when it matches. Up to 1000 characters.
                </p>
              </div>
              <label className="pop-check">
                <input
                  type="checkbox"
                  checked={concepts}
                  onChange={(e) => setConcepts(e.target.checked)}
                />
                Use approved concepts for expansion
              </label>
              <p className="pop-budget">
                <Icon name="clock" />
                <span>
                  About <b>3 queries</b> ·{" "}
                  <b>
                    {keyed.length} {keyed.length === 1 ? "provider" : "providers"}
                  </b>{" "}
                  · <b>~{Math.max(1, Math.ceil((3 * keyed.length) / 6))} min</b>
                </span>
              </p>
            </div>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            {...(reason ? unavailable(`Agent unavailable: ${reason}`) : {})}
            disabled={!reason && (busy || !question.trim() || status.data === undefined)}
            onClick={() => void ask()}
          >
            <Icon name="sparkle" />
            Search with the agent
          </button>
        </div>
        <Notice error={error ?? status.error} />
      </section>
      {lastRun && (
        <div className="lastrun" role="status">
          <Icon name="check" className="ico-agent" />
          <span>
            <b>Last run</b> · {lastRun.queries.length} queries ·{" "}
            {new Set(lastRun.queries.flatMap((q) => q.providers)).size}{" "}
            {new Set(lastRun.queries.flatMap((q) => q.providers)).size === 1
              ? "provider"
              : "providers"}{" "}
            · {lastRun.found} found · {lastRun.screened} screened · {relativeTime(lastRun.ts)}
          </span>
          <button
            className="btn btn-ghost btn-sm lnk"
            type="button"
            {...(!onOpenDetails ? unavailable("Run details dock is not built") : {})}
            onClick={onOpenDetails}
          >
            Details
          </button>
        </div>
      )}
    </>
  );
}

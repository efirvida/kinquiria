import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { listOf } from "../../i18n/list";
import { Icon, type IconName } from "../../ui/Icon";
import { RunStateLabel } from "./SessionState";
import type { Item, RunState } from "./types";
import { duration } from "./when";
import { doneWords, lookedWords } from "./work-words";

export type ToolItem = Extract<Item, { kind: "tool" }>;
export type WorkItem = Extract<Item, { kind: "work" }>;

/** Milliseconds since `ts`, counted again every second while `live`. */
function useElapsed(ts: string | number | undefined, live: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (ts === undefined || !live) return undefined;
  const from = new Date(ts).getTime();
  return Number.isNaN(from) ? undefined : now - from;
}

/** "0:41" since then, while it runs; "" when that is not known. */
export function useElapsedWords(since: number | undefined, live: boolean): string {
  const elapsed = useElapsed(since, live);
  return elapsed === undefined ? "" : duration(elapsed);
}

/**
 * A line that says what the agent does or did, and opens to its steps (agent.html `.trace`). While it runs it counts
 * the time and offers to stop the agent.
 */
export function WorkLine({
  icon,
  words,
  end,
  state,
  since,
  task = false,
  empty = false,
  onCancel,
  children,
}: {
  icon: IconName;
  words: string;
  /** What came of it: "3 steps", "5 passages", "1:52". */
  end?: string | undefined;
  state: RunState;
  since: string | undefined;
  /** Work of its own beside the conversation. */
  task?: boolean;
  empty?: boolean;
  onCancel?: (() => void) | undefined;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const running = state === "running";
  const elapsed = useElapsed(since, running);
  const line = (
    <details className={`trace${task && running ? " is-subagent" : ""}${empty ? " is-empty" : ""}`}>
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <Icon name={icon} className="tool-ico" />
        <span className="trunc">{words}</span>
        {state === "error" ? (
          <span className="end">
            <RunStateLabel state="error" />
          </span>
        ) : (
          <span className="end tnum">
            {running ? (elapsed === undefined ? "" : duration(elapsed)) : end}
          </span>
        )}
      </summary>
      <ul className="detail steps">{children}</ul>
    </details>
  );
  if (!running || onCancel === undefined) return line;
  const what = words.charAt(0).toLocaleLowerCase(i18n.locale) + words.slice(1);
  return (
    <div className="ag-work">
      {line}
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        aria-label={t`Cancel ${what}`}
        title={t`Stops what the agent is doing`}
        onClick={onCancel}
      >
        {t`Cancel`}
      </button>
    </div>
  );
}

type Sort = "look" | "search" | "write" | "run" | "proof" | "jobs" | "send-job" | "other";
/** The sort of work a tool does, from its name: a line speaks of the work, its steps name the tool. */
function sortOf(tool: string): Sort {
  if (tool === "proof_check") return "proof";
  if (tool === "computers_read") return "jobs";
  if (tool === "computers_send") return "send-job";
  if (/write|edit|patch|create|propose|curat|rename|promote|bind/i.test(tool)) return "write";
  if (/run|bash|exec|test|shell|terminal|python|compute/i.test(tool) && !/discover/i.test(tool))
    return "run";
  if (/discover|candidate|openalex|crossref|web/i.test(tool)) return "search";
  if (
    /library|retriev|passage|reference|source|workspace|note|manuscript|script_read|proof_read|kept_results|claim|ledger|trace|check|verify/i.test(
      tool,
    )
  )
    return "look";
  return "other";
}
const ICON: Record<Sort, IconName> = {
  look: "book-open",
  search: "search",
  write: "pencil",
  run: "terminal",
  proof: "check-circle",
  jobs: "list-checks",
  "send-job": "terminal",
  other: "sparkle",
};

/** "library, notes and claims": the places the steps of a line looked in. */
function placesOf(steps: readonly ToolItem[]): string {
  const looked = (test: RegExp) => steps.some((step) => test.test(step.tool));
  const places = [
    ...(looked(/library|retriev|passage|reference|source/i) ? [t`library`] : []),
    ...(looked(/note(?!book)|workspace/i) ? [t`notes`] : []),
    ...(looked(/notebook/i) ? [t`notebooks`] : []),
    ...(looked(/manuscript/i) ? [t`manuscript`] : []),
    ...(looked(/script_read/i) && !looked(/manuscript/i) ? [t`scripts`] : []),
    ...(looked(/proof_read/i) ? [t`proofs`] : []),
    ...(looked(/claim|ledger|trace|check|verify/i) ? [t`claims`] : []),
    ...(looked(/kept_results/i) ? [t`results`] : []),
  ];
  return listOf(places);
}

function wordsOf(sort: Sort, steps: readonly ToolItem[], running: boolean): string {
  switch (sort) {
    case "look": {
      const places = placesOf(steps);
      return running ? t`Looking in your ${places}` : t`Looked in your ${places}`;
    }
    case "search":
      return running ? t`Searching the literature` : t`Searched the literature`;
    case "write":
      return running ? t`Writing in the project` : t`Wrote in the project`;
    case "run":
      return running ? t`Running a calculation` : t`Ran a calculation`;
    case "proof":
      return running ? t`Checking the proof with Lean` : t`Checked the proof with Lean`;
    case "jobs":
      return running
        ? t`Looking at the jobs on other computers`
        : t`Looked at the jobs on other computers`;
    case "send-job":
      return running
        ? t`Proposing a job for another computer`
        : t`Proposed a job for another computer`;
    case "other":
      return running ? t`Working in the project` : t`Worked in the project`;
  }
}

/** The tool calls one after another, as lines of work: calls of the same sort are the steps of one line. */
export function StepLines({
  tools,
  grounded,
  onCancel,
}: {
  tools: readonly ToolItem[];
  grounded: boolean;
  onCancel?: (() => void) | undefined;
}) {
  const lines: { sort: Sort; steps: ToolItem[] }[] = [];
  for (const tool of tools) {
    const sort = grounded ? "look" : sortOf(tool.tool);
    const last = lines.at(-1);
    if (last?.sort === sort) last.steps.push(tool);
    else lines.push({ sort, steps: [tool] });
  }
  return lines.map(({ sort, steps }) => {
    const running = steps.some((step) => step.state === "running");
    const count = steps.length;
    const counted = steps.filter((step) => step.found !== undefined);
    const found = counted.reduce((sum, step) => sum + (step.found ?? 0), 0);
    const empty = counted.length > 0 && found === 0;
    return (
      <WorkLine
        key={steps[0]?.id}
        icon={ICON[sort]}
        words={
          grounded
            ? running
              ? t`Looking in your sources`
              : t`Looked in your sources`
            : wordsOf(sort, steps, running)
        }
        end={
          empty
            ? t`nothing found`
            : counted.length > 0
              ? plural(found, { one: "# passage", other: "# passages" })
              : plural(count, { one: "# step", other: "# steps" })
        }
        state={
          running ? "running" : steps.every((step) => step.state === "error") ? "error" : "done"
        }
        since={steps.find((step) => step.state === "running")?.ts}
        empty={empty}
        onCancel={onCancel}
      >
        {steps.map((step) =>
          grounded ? (
            <Fragment key={step.id}>
              {lookedWords(step).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </Fragment>
          ) : (
            <li key={step.id}>
              <code>{step.tool}</code>
              {step.summary !== "" && ` ${step.summary}`}
              {step.state === "error" && <> {t`It failed.`}</>}
            </li>
          ),
        )}
      </WorkLine>
    );
  });
}

/** What the agent handed on, by the work it is: never by who does it. */
function taskWords(label: string, running: boolean): { words: string; icon: IconName } {
  switch (label) {
    case "Searching":
      return {
        words: running ? t`Searching the literature` : t`Searched the literature`,
        icon: "search",
      };
    case "Reading":
      return { words: running ? t`Reading sources` : t`Read sources`, icon: "book-open" };
    case "Analysis":
      return {
        words: running ? t`Running a calculation` : t`Ran a calculation`,
        icon: "terminal",
      };
    case "Writing":
      return { words: running ? t`Writing` : t`Wrote`, icon: "pencil" };
    case "Reviewing":
      return { words: running ? t`Reviewing` : t`Reviewed`, icon: "list-checks" };
    case "Judging":
      return {
        words: running ? t`Weighing the reviews` : t`Weighed the reviews`,
        icon: "list-checks",
      };
    default:
      return { words: running ? t`Working` : t`Worked`, icon: "sparkle" };
  }
}

/** A piece of work of its own, with how long it takes or took. */
export function TaskLine({
  item,
  onCancel,
}: {
  item: WorkItem;
  onCancel?: (() => void) | undefined;
}) {
  const { words, icon } = taskWords(item.label, item.state === "running");
  return (
    <WorkLine
      icon={icon}
      words={words}
      end={item.durationMs === undefined ? undefined : duration(item.durationMs)}
      state={item.state}
      since={item.ts}
      task
      onCancel={onCancel}
    >
      {doneWords(item).map((did) => (
        <li key={did}>{did}</li>
      ))}
      {item.state !== "error" && (
        <li>
          {item.state === "running"
            ? t`Its result comes to this conversation.`
            : t`Its result is in this conversation.`}
        </li>
      )}
    </WorkLine>
  );
}

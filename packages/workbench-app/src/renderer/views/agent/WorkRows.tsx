import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode } from "react";
import { listOf } from "../../i18n/list";
import { Icon, type IconName } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import { duration, useElapsed } from "../../ui/when";
import { RunStateLabel } from "./SessionState";
import type { Item, RunState } from "./types";
import { doneWords, lookedWords } from "./work-words";

export type ToolItem = Extract<Item, { kind: "tool" }>;
export type WorkItem = Extract<Item, { kind: "work" }>;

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
            {task ? (
              <StatusLabel tone="error" icon="x-circle">{t`Not done`}</StatusLabel>
            ) : (
              <RunStateLabel state="error" />
            )}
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

type Sort = NonNullable<ToolItem["does"]>;
const ICON: Record<Sort, IconName> = {
  look: "book-open",
  search: "search",
  write: "pencil",
  "write-there": "pencil",
  suggest: "pencil",
  run: "terminal",
  proof: "check-circle",
  jobs: "list-checks",
  "send-job": "terminal",
  outside: "external",
  other: "sparkle",
};

/** "library, notes and claims": the places the steps of a line looked in. */
function placesOf(steps: readonly ToolItem[]): string {
  const words: Record<NonNullable<ToolItem["place"]>, string> = {
    library: t`library`,
    notes: t`notes`,
    notebooks: t`notebooks`,
    manuscript: t`manuscript`,
    scripts: t`scripts`,
    proofs: t`proofs`,
    claims: t`claims`,
    results: t`results`,
    files: t`files`,
  };
  const looked = new Set(steps.map(({ place }) => place));
  const places = Object.entries(words).flatMap(([place, word]) =>
    looked.has(place as keyof typeof words) ? [word] : [],
  );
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
    case "write-there":
      return running ? t`Writing on another computer` : t`Wrote on another computer`;
    case "suggest":
      return running ? t`Suggesting a change` : t`Suggested a change`;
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
    case "outside":
      return running ? t`Asking another program` : t`Asked another program`;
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
    const sort = grounded ? "look" : (tool.does ?? "other");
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
              {wordsOf(sort, [step], step.state === "running")}
              {step.summary !== "" && `: ${step.summary}`}
              {step.state === "error" && <> {t`It failed.`}</>}
            </li>
          ),
        )}
      </WorkLine>
    );
  });
}

/** What the agent handed on, by the work it is: never by who does it. What was not done is not told as done. */
function taskWords({ label, state, did }: WorkItem): { words: string; icon: IconName } {
  const say = (running: string, done: string, not: string) =>
    state === "running" ? running : state === "error" ? not : done;
  switch (label) {
    case "Searching":
      return {
        words: say(
          t`Searching the literature`,
          t`Searched the literature`,
          t`Search of the literature`,
        ),
        icon: "search",
      };
    case "Reading":
      return {
        words: say(t`Reading sources`, t`Read sources`, t`Reading of sources`),
        icon: "book-open",
      };
    case "Analysis":
      return {
        words: say(
          t`Working on the analysis`,
          did?.some(({ kind }) => kind === "run-cell" || kind === "run-script")
            ? t`Ran a calculation`
            : t`Worked on the analysis`,
          t`Analysis`,
        ),
        icon: "terminal",
      };
    case "Writing":
      return { words: say(t`Writing`, t`Wrote`, t`Writing`), icon: "pencil" };
    case "Reviewing":
      return { words: say(t`Reviewing`, t`Reviewed`, t`Review`), icon: "list-checks" };
    case "Judging":
      return {
        words: say(t`Weighing the reviews`, t`Weighed the reviews`, t`Comparison of the reviews`),
        icon: "list-checks",
      };
    default:
      return { words: say(t`Working`, t`Worked`, t`Piece of work`), icon: "sparkle" };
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
  const { words, icon } = taskWords(item);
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

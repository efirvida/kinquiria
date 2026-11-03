import type { Events } from "@kinquiria/workbench-server/protocol";
import { Icon } from "../../ui/Icon";

type SessionState = Events["agent.state"]["state"];

/** The agent task behind "Ask the agent": being started, running or finished, or refused (no model, or another error). */
export type GroupingTask =
  | { readonly state: "asking" }
  | {
      readonly state: "started";
      readonly taskId: string;
      readonly keywordCount: number;
      readonly session: SessionState;
      readonly message?: string;
    }
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "failed"; readonly reason: string };

/**
 * What the agent task that groups the keywords is doing, in words. Its proposals are the pairs of the queue
 * (agent origin, an answer that flipped is Unstable, an abstention Cannot tell); nothing here decides anything.
 */
export function GroupingStatus({ task }: { task: GroupingTask }) {
  if (task.state === "unavailable" || task.state === "failed")
    return (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {task.reason}
      </p>
    );
  return (
    <p className="notice" role="status">
      <Icon
        name={task.state === "started" && task.session === "idle" ? "check-circle" : "sparkle"}
      />
      {task.state === "asking"
        ? "Starting the agent."
        : task.session === "error"
          ? `The agent stopped with an error${task.message === undefined ? "." : `: ${task.message}`}`
          : task.session === "needs_you"
            ? "The agent is waiting for you in its session."
            : task.session === "idle"
              ? `The agent finished grouping ${task.keywordCount} keywords. Its proposals, if any, are in the queue.`
              : `The agent is grouping ${task.keywordCount} keywords into preferred terms. Proposals appear here as it answers; nothing is bound.`}
    </p>
  );
}

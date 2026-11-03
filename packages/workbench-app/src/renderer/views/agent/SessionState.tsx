import type { IconName } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import type { RunState, SessionStateName } from "./types";

const SESSION: Record<SessionStateName, { tone: Tone; icon: IconName; words: string }> = {
  idle: { tone: "off", icon: "clock", words: "Idle" },
  working: { tone: "agent", icon: "refresh", words: "Running" },
  needs_you: { tone: "on", icon: "comment", words: "Needs you" },
  error: { tone: "error", icon: "x-circle", words: "Error" },
};

const RUN: Record<RunState, { tone: Tone; icon: IconName; words: string }> = {
  running: { tone: "agent", icon: "refresh", words: "Running" },
  done: { tone: "off", icon: "check", words: "Done" },
  error: { tone: "error", icon: "x-circle", words: "Error" },
};

/** The state of a session: an icon and words, never colour alone. */
export function SessionState({ state }: { state: SessionStateName }) {
  const { tone, icon, words } = SESSION[state];
  return (
    <StatusLabel tone={tone} icon={icon}>
      {words}
    </StatusLabel>
  );
}

/** The state of a session as the side panel's sub-line says it: the mockup's indigo dot and "Running" while it works. */
export function SessionSub({ state }: { state: SessionStateName }) {
  if (state === "working")
    return (
      <span className="sess-run">
        <span className="adot" aria-hidden="true" />
        {SESSION.working.words}
      </span>
    );
  return <span>{SESSION[state].words}</span>;
}

/** The state of a tool call or a piece of work. */
export function RunStateLabel({ state }: { state: RunState }) {
  const { tone, icon, words } = RUN[state];
  return (
    <StatusLabel tone={tone} icon={icon}>
      {words}
    </StatusLabel>
  );
}

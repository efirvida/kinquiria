import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { go } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable, unavailableBecause } from "../../ui/Unavailable";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { counted, startedAt } from "./citations";
import { GroundedScope } from "./GroundedScope";
import { SessionPopover } from "./SessionPopover";
import { SessionState } from "./SessionState";
import { type Answer, isBusy, KIND_WORDS, kindIcon, type Session } from "./types";
import { useConversation } from "./useConversation";
import { clock } from "./when";

/** The environment of the session: the lockfile and its digest are not reported to the app yet. */
function EnvironmentBadge() {
  return (
    <span
      className="run-badge"
      title={unavailableBecause("the session does not report its environment")}
    >
      <Icon name="lock" />
      <span className="env">Environment</span>
      <span className="state">
        <Icon name="clock" />
        not yet available
      </span>
    </span>
  );
}

/** One session: its header, the trace with any open dialog, and the composer. */
export function SessionView({ session }: { session: Session }) {
  const bridge = useBridge();
  const conversation = useConversation(session.id);
  const [problem, setProblem] = useState<string>();
  const busy = isBusy(session.state);
  const grounded = session.grounded;

  const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
    try {
      await run();
      setProblem(undefined);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    }
  };

  const shown =
    problem ??
    (session.state === "error"
      ? (session.message ?? "The agent stopped unexpectedly.")
      : undefined) ??
    conversation.error;

  return (
    <section
      className="session"
      aria-label={
        grounded === undefined ? KIND_WORDS[session.kind].one : "Grounded research session"
      }
    >
      <header className="s-head">
        <div className="col">
          <div className="s-row">
            <div className="s-title-wrap">
              <h1 className="s-title">{session.title}</h1>
              <span className="kind-badge">
                <Icon name={kindIcon(session.kind)} />
                {KIND_WORDS[session.kind].one}
              </span>
            </div>
            {session.kind === "literature" && (
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label="Open in Discover"
                title="Open in Discover"
                onClick={() => go("discover")}
              >
                <Icon name="external" />
              </button>
            )}
            {grounded !== undefined && (
              <GroundedScope sessionId={session.id} grounded={grounded} onProblem={setProblem} />
            )}
            {session.kind === "research" && grounded === undefined && (
              <SessionPopover
                label="What the agent can do"
                chip={
                  <>
                    <Icon name="lock" />
                    Writes need you
                  </>
                }
              >
                <h2>The agent plans, then hands off</h2>
                <p className="pop-sub">
                  It plans the work and hands each kind of task off, in the background when it is
                  long.
                </p>
                <ul className="pop-tools">
                  <li>
                    <b>Literature search</b>
                    <span>Read-only exploration</span>
                  </li>
                  <li>
                    <b>Extraction</b>
                    <span>Bounded extraction or computation</span>
                  </li>
                  <li>
                    <b>Writing</b>
                    <span>Synthesis, no new claims</span>
                  </li>
                  <li>
                    <b>Verification</b>
                    <span>Evidence checks</span>
                  </li>
                  <li>
                    <b>Method review</b>
                    <span>Method review</span>
                  </li>
                </ul>
                <div className="pop-note">
                  <Icon name="lock" />
                  <span>
                    Every change to a manuscript, map, note or the record is a proposal or a
                    confirmation that only a person gives.
                  </span>
                </div>
              </SessionPopover>
            )}
            {session.kind === "code" && (
              <SessionPopover
                label="Grounding tools"
                chip={
                  <>
                    <Icon name="book-open" />
                    Grounding · Project knowledge: <span className="on">not reported</span>
                  </>
                }
              >
                <h2>Project knowledge: not reported</h2>
                <Unavailable title="The grounding tools">
                  The server does not report which tools ground a code session in the project.
                </Unavailable>
                <div className="pop-note">
                  <Icon name="lock" />
                  <span>
                    Read-only. A code session cannot change the ledger, library or notes; findings
                    become proposals.
                  </span>
                </div>
              </SessionPopover>
            )}
            {session.kind !== "literature" && (
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label="Session options"
                {...unavailable("Session options")}
              >
                <Icon name="more" />
              </button>
            )}
          </div>
          <div className="s-row s-meta">
            {session.kind === "literature" && (
              <>
                <span className="item">
                  <Icon name="compass" />
                  Started from Discover
                </span>
                <span className="dotsep" aria-hidden="true" />
                <span className="item">
                  <Icon name="clock" />
                  Started {clock(session.createdAt)}
                </span>
                <span className="dotsep" aria-hidden="true" />
              </>
            )}
            {grounded !== undefined && (
              <>
                <span className="item">
                  <Icon name="library" />
                  {`${counted(grounded.sources, "source", "sources")}, ${counted(grounded.notes, "note", "notes")}`}
                </span>
                <span className="dotsep" aria-hidden="true" />
                <span className="item">
                  <Icon name="clock" />
                  Started {startedAt(session.createdAt)}
                </span>
              </>
            )}
            {session.kind === "research" && grounded === undefined && (
              <>
                <span
                  className="item"
                  title={unavailableBecause("the session does not record its library")}
                >
                  <Icon name="library" />
                  Library: not yet available
                </span>
                <span className="dotsep" aria-hidden="true" />
                <span className="item">
                  <Icon name="clock" />
                  Started {clock(session.createdAt)}
                </span>
                <span className="dotsep" aria-hidden="true" />
                <EnvironmentBadge />
                <span className="dotsep" aria-hidden="true" />
              </>
            )}
            {session.kind === "code" && (
              <>
                <span
                  className="item"
                  title={unavailableBecause("a code session is not bound to a repository")}
                >
                  <Icon name="folder" />
                  Repository: not yet available
                </span>
                <span className="item" title={unavailableBecause("no repository, so no branch")}>
                  <Icon name="git-branch" />
                  Branch: not yet available
                </span>
                <span className="dotsep" aria-hidden="true" />
                <EnvironmentBadge />
                <span className="dotsep" aria-hidden="true" />
              </>
            )}
            {grounded === undefined && <SessionState state={session.state} />}
          </div>
        </div>
      </header>
      {grounded !== undefined ? (
        <div className="s-mode">
          <div className="col">
            <Icon name="info" />
            <p>
              <b>Grounded.</b> The agent answers from the sources you selected and cites the passage
              behind each statement. What it cannot find there, it says; it does not fill the gap
              from memory.
            </p>
          </div>
        </div>
      ) : session.kind !== "literature" ? (
        <div className="s-mode">
          <div className="col">
            <Icon name="info" />
            <p>
              {session.kind === "research"
                ? "The agent plans first and asks before it imports, edits or runs anything."
                : "The agent writes and tests the code, grounded in the project's sources and notes."}
            </p>
          </div>
        </div>
      ) : (
        <div className="s-mode">
          <div className="col">
            <Icon name="info" />
            <p>
              This search was started from Discover. Its results and relevance proposals are listed
              there; nothing is imported until you choose.
            </p>
          </div>
        </div>
      )}
      <Conversation
        items={conversation.items}
        dialogs={conversation.dialogs}
        busy={false}
        {...(grounded === undefined
          ? {}
          : {
              grounded: {
                sessionId: session.id,
                notes: grounded.items.find((item) => item.kind === "notes")?.label ?? "Notes",
              },
            })}
        onAnswer={(dialogId, answer: Answer) =>
          void attempt(async () => {
            await bridge.request("agent.dialog.answer", {
              sessionId: session.id,
              dialogId,
              answer,
            });
            conversation.reload();
          })
        }
      />
      {shown !== undefined && (
        <div className="col">
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {shown}
          </p>
        </div>
      )}
      <Composer
        disabled={false}
        kind={session.kind}
        grounded={grounded !== undefined}
        working={busy}
        onSend={(text) =>
          attempt(() => bridge.request("agent.prompt", { sessionId: session.id, text }))
        }
        onStop={() => void attempt(() => bridge.request("agent.abort", { sessionId: session.id }))}
      />
    </section>
  );
}

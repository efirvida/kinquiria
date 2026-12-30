import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { useOnScreen } from "../../shell/on-screen";
import { chooseSession } from "../../shell/useForYou";
import { Reason, useAgentModel } from "../../ui/AgentModel";
import { Ask } from "../../ui/Ask";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { clock } from "../../ui/when";
import { AboutSession } from "./AboutSession";
import { Composer } from "./Composer";
import { Conversation, type Said } from "./Conversation";
import { scopeWords } from "./citation-words";
import { answeredWords } from "./DialogRemember";
import { permissionSubject } from "./permission-words";
import { setUpReview } from "./review/review-model";
import { useSubjects } from "./review/useSubjects";
import { type Answer, isBusy, type MessageExtras, type OpenDialog, type Session } from "./types";
import { useConversation } from "./useConversation";
import { useModels } from "./useModels";

/** One session: its header, the conversation with what the agent asks, and the message box. */
export function SessionView({
  session,
  sessions,
  onBranch,
}: {
  session: Session;
  sessions: readonly Session[];
  /** The conversation went on another way, in this session. */
  onBranch(sessionId: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const sessionId = session.id;
  const conversation = useConversation(sessionId);
  useOnScreen(sessionId);
  const [problem, setProblem] = useState<string>();
  const [said, setSaid] = useState<readonly Said[]>([]);
  const [asking, setAsking] = useState<"rename" | "delete" | "again">();
  const [editing, setEditing] = useState<string>();
  const agent = useAgentModel();
  const models = useModels(session);
  const busy = isBusy(session.state);
  const { grounded, outside, run } = session;
  const subject = useSubjects()[0]?.subject;

  const attempt = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      setProblem(undefined);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    }
  };
  const send = (text: string, extras: MessageExtras) => {
    setSaid([]);
    return attempt(() => bridge.request("agent.prompt", { sessionId, text, ...extras }));
  };
  const answer = (dialog: OpenDialog, given: Answer) =>
    void attempt(async () => {
      const { dialogId, request } = dialog;
      await conversation.answer(dialogId, given);
      setSaid((before) => [...before, { key: dialogId, ...saidOf(request, given) }]);
    });
  const saidOf = (request: OpenDialog["request"], given: Answer): Omit<Said, "key"> => {
    if (request.kind === "confirm") {
      const title = permissionSubject(request);
      const allowed =
        typeof given === "object" && given !== null ? given.approved === true : given === true;
      if (request.remember !== undefined)
        return { allowed, words: answeredWords(request.remember, allowed) };
      return { allowed, words: allowed ? t`Allowed: ${title}` : t`Not allowed: ${title}` };
    }
    const { title } = request;
    const words = String(given);
    return given === null
      ? { allowed: false, words: t`You left it to the agent: ${title}` }
      : { allowed: true, words: t`Answered: ${words}` };
  };

  const shown =
    problem ??
    (session.state === "error"
      ? (session.message ?? t`The agent stopped unexpectedly.`)
      : undefined) ??
    conversation.error;
  const scope = grounded === undefined ? "" : scopeWords(grounded);
  const name =
    outside !== undefined
      ? t`${outside} in this project`
      : grounded !== undefined
        ? t`Grounded research session`
        : session.kind === "literature"
          ? t`Literature search`
          : t`Research session`;

  return (
    <section
      className="session"
      aria-label={name}
      onKeyDown={(event) => {
        if (event.key !== "F2" || event.defaultPrevented) return;
        event.preventDefault();
        setAsking("rename");
      }}
    >
      <header className="s-head">
        <div className="col">
          <div className="s-row">
            <div className="s-title-wrap">
              <h1 className="s-title" title={session.title}>
                {session.title}
              </h1>
              <p className="s-sub">
                {outside !== undefined ? (
                  <Trans>Works in this project from its own window</Trans>
                ) : grounded === undefined ? (
                  name
                ) : (
                  <Trans>Answers only from {scope}</Trans>
                )}
              </p>
            </div>
            {outside === undefined && (
              <AboutSession
                session={session}
                onScope={(libraries, notes) =>
                  void attempt(() =>
                    bridge.request("agent.session.setScope", { sessionId, libraries, notes }),
                  )
                }
              />
            )}
            <MenuButton
              commands={t`This session`}
              label={t`Session options`}
              rows={[
                {
                  label: t`Rename…`,
                  icon: "pencil",
                  hint: "F2",
                  run: () => setAsking("rename"),
                },
                ...(outside !== undefined
                  ? []
                  : [
                      {
                        label: t`Ask for an independent review`,
                        icon: "list-checks",
                        agent: true,
                        ...(subject === undefined
                          ? { reason: t`The project has no claim and no manuscript yet.` }
                          : { run: () => void attempt(() => setUpReview(bridge, subject)) }),
                      } as const,
                    ]),
                "-",
                {
                  label: t`Delete…`,
                  icon: "trash",
                  run: () => setAsking("delete"),
                },
              ]}
            />
          </div>
        </div>
      </header>
      <Conversation
        items={conversation.items}
        outside={outside}
        dialogs={conversation.dialogs}
        said={said}
        working={session.state === "working"}
        grounded={
          grounded === undefined
            ? undefined
            : {
                sessionId,
                onLook: () =>
                  void send(t`Look in my sources and answer my last question from them.`, {}),
              }
        }
        after={
          run !== undefined && (
            // biome-ignore lint/a11y/useSemanticElements: the mockup draws the actions as a div with role="group"
            <div className="msg-actions" role="group" aria-label={t`Answer actions`}>
              <a className="btn btn-sm" href={HREF.discover}>
                <Icon name="compass" />
                <Trans>Decide in Discover</Trans>
              </a>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => setAsking("again")}
              >
                <Icon name="refresh" />
                <Trans>Search again</Trans>
              </button>
            </div>
          )
        }
        asking={
          asking === "again" ? (
            <SearchAgain
              session={session}
              question={conversation.items.find((item) => item.kind === "user_text")?.text ?? ""}
              onDeny={() => {
                setAsking(undefined);
                setSaid([{ key: "again", allowed: false, words: t`Not repeated.` }]);
              }}
              onProblem={setProblem}
            />
          ) : undefined
        }
        onAnswer={answer}
        answering={conversation.answering}
        onCancel={
          outside === undefined
            ? () => void attempt(() => bridge.request("agent.abort", { sessionId }))
            : undefined
        }
        again={{
          sessions,
          can: session.kind === "research" && agent.state !== "none" && agent.state !== "unknown",
          working: busy,
          editing,
          onEdit: setEditing,
          onOpen: chooseSession,
          onSend: (itemId, text, extras) =>
            attempt(async () => {
              const branch = await bridge.request("agent.session.branch", {
                sessionId,
                itemId,
                text,
                ...extras,
              });
              onBranch(branch.sessionId);
            }),
        }}
      />
      {shown !== undefined && (
        <div className="col">
          <Failure>
            <Reason text={shown} />
          </Failure>
        </div>
      )}
      {outside !== undefined ? (
        <FromItsWindow program={outside} />
      ) : (
        <Composer
          place="page"
          naming
          grounded={grounded !== undefined}
          working={busy}
          // A programming conversation of before is kept to be read (ADR-0077 decision 6).
          {...(session.kind === "code"
            ? { disabled: true, placeholder: t`This conversation can be read, and not continued.` }
            : {})}
          model={{
            models,
            onChoose: (choice) =>
              void attempt(() =>
                bridge.request("agent.session.setModel", { sessionId, ...choice }),
              ),
          }}
          onSend={send}
        />
      )}
      {asking === "rename" && (
        <Rename
          session={session}
          onClose={() => setAsking(undefined)}
          onRename={(title) =>
            attempt(() => bridge.request("agent.session.rename", { sessionId, title }))
          }
        />
      )}
      {asking === "delete" && (
        <Ask
          title={t`Delete this session?`}
          note={t`The conversation is deleted. What it changed in the project stays.`}
          actions={[
            { label: t`Cancel`, focus: true, run: () => setAsking(undefined) },
            {
              label: t`Delete`,
              look: "danger",
              run: () => {
                setAsking(undefined);
                void attempt(() => bridge.request("agent.session.delete", { sessionId }));
              },
            },
          ]}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </section>
  );
}

/** In place of the message box: the person talks with this program in its own window. */
function FromItsWindow({ program }: { program: string }) {
  return (
    <div className="s-composer">
      <div className="col">
        <p className="ag-outside">
          <Icon name="external" />
          <span>
            <Trans>
              You talk with {program} in its own window. Here you see what it does in the project,
              and answer what it asks.
            </Trans>{" "}
            <a href={`${HREF["settings-models"]}/outside`}>
              <Trans>What it may do…</Trans>
            </a>
          </span>
        </p>
      </div>
    </div>
  );
}

function Rename({
  session,
  onClose,
  onRename,
}: {
  session: Session;
  onClose(): void;
  onRename(title: string): Promise<boolean>;
}) {
  const { t } = useLingui();
  const id = useId();
  const [title, setTitle] = useState(session.title);
  const save = async () => {
    if (title.trim() !== "" && (await onRename(title.trim()))) onClose();
  };
  return (
    <Ask
      title={t`Rename the session`}
      wide
      actions={[
        { label: t`Cancel`, run: onClose },
        { label: t`Rename`, look: "primary", run: () => void save() },
      ]}
      onCancel={onClose}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={id}>
          <Trans>Name</Trans>
        </label>
        <input
          className="input"
          id={id}
          data-autofocus=""
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
          }}
        />
      </div>
    </Ask>
  );
}

/** Before the same search runs twice: when it ran, and what it found. */
function SearchAgain({
  session,
  question,
  onDeny,
  onProblem,
}: {
  session: Session;
  question: string;
  onDeny(): void;
  onProblem(message: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const asked = useRequest("discover.session", { sessionId: session.id });
  const at = clock(session.createdAt);
  const found = session.run?.found ?? 0;
  const again = async () => {
    setBusy(true);
    try {
      const { screened: _screened, ...options } = asked.data ?? { screened: 0 };
      const created = await bridge.request("discover.ask", { question, ...options });
      chooseSession(created.sessionId);
    } catch (failure) {
      onProblem(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the card as a section with role="group"
    <section className="dialog is-inline" role="group" aria-labelledby={id}>
      <div className="dialog-head">
        <Icon name="lock" />
        <div>
          <h2 className="dialog-title" id={id}>
            {t`Run the same search again?`}
          </h2>
          <p className="dialog-note">
            <Trans>
              It ran at {at} and found {found} works. The same search again will probably find the
              same, and it uses the model once more.
            </Trans>
          </p>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onDeny}>
          <Trans>Deny</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || asked.data === undefined}
          onClick={() => void again()}
        >
          <Trans>Allow</Trans>
        </button>
      </div>
    </section>
  );
}

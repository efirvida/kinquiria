/**
 * Small parts every vocabulary page shares (docs/design/mockups/vocabulary-ui.js): who gave a keyword to its references,
 * the line that says what happened with its Undo, the dialog with one decision, and *Suggest missing keywords*.
 */

import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { messageOf, refusalOf, useBridge, useEvent } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { HREF, useRoute } from "../../route";
import { AgentButton, Reason } from "../../ui/AgentModel";
import { Icon, type IconName } from "../../ui/Icon";
import type { MenuAction } from "../../ui/Menu";
import { Modal } from "../../ui/Modal";
import type { KeywordMember } from "./keyword-group-list";
import { fileName } from "./library-import";
import { isWritable, type Location, nameOf } from "./types";

/** Who gave a keyword, a term or a variant to its references: the authors, the agent or the person. */
export function Origin({
  row,
}: {
  row: Pick<KeywordMember, "extracted" | "inferred" | "manual" | "written">;
}) {
  const { t } = useLingui();
  const { extracted, inferred, manual, written } = row;
  return (
    <span className="kt-prov">
      {extracted + inferred + manual === 0 && written && (
        <span>{t`by you, no references yet`}</span>
      )}
      {extracted > 0 && (
        <span title={t`Printed by the authors in their keywords`}>
          <Trans>{extracted} by authors</Trans>
        </span>
      )}
      {inferred > 0 && (
        <span
          className="is-inferred"
          title={t`Suggested by the agent and accepted by you. The authors did not print it.`}
        >
          <Icon name="sparkle" />
          <Trans>{inferred} by the agent</Trans>
        </span>
      )}
      {manual > 0 && (
        <span title={t`Added by you`}>
          <Icon name="user" />
          <Trans>{manual} by you</Trans>
        </span>
      )}
    </span>
  );
}

interface Said {
  readonly text: ReactNode;
  readonly undo?: (() => Promise<unknown>) | undefined;
  readonly wrong?: boolean | undefined;
  /** The session of the agent this waits for: when it ends, the line says so. */
  readonly task?: string | undefined;
  /** How many suggestions waited when it was asked. */
  readonly before?: number | undefined;
}
interface Speech {
  readonly said: Said | undefined;
  readonly waiting?: number | undefined;
  /** One line at the foot of the page; `undo` adds an Undo button. */
  say(text: ReactNode, undo?: () => Promise<unknown>): void;
  /** What the agent was asked to read; when it finishes, the line says what waits. */
  sayAsked(text: ReactNode, task: string): void;
  /** What went wrong, in the same place. */
  fail(failure: unknown): void;
  hide(): void;
}
const SpeechContext = createContext<Speech>({
  said: undefined,
  say: () => undefined,
  sayAsked: () => undefined,
  fail: () => undefined,
  hide: () => undefined,
});
export const useSay = (): Speech => useContext(SpeechContext);

export function SpeechProvider({
  waiting,
  children,
}: {
  /** How many suggestions wait for the person, where the page has them. */
  waiting?: number | undefined;
  children: ReactNode;
}) {
  const route = useRoute();
  const [said, setSaid] = useState<Said>();
  // What was said belongs to the page it was said on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page starts silent
  useEffect(() => setSaid(undefined), [route]);
  const say = useCallback(
    (text: ReactNode, undo?: () => Promise<unknown>) => setSaid({ text, undo }),
    [],
  );
  const sayAsked = useCallback(
    (text: ReactNode, task: string) => setSaid({ text, task, before: waiting }),
    [waiting],
  );
  useEvent("agent.state", ({ sessionId, state }) => {
    if (sessionId !== said?.task || (state !== "idle" && state !== "error")) return;
    setSaid(
      state === "idle"
        ? { text: <Finished before={said.before ?? 0} /> }
        : { text: <Trans>The agent could not finish. Its session says why.</Trans>, wrong: true },
    );
  });
  const fail = useCallback(
    (failure: unknown) => setSaid({ text: <Reason text={messageOf(failure)} />, wrong: true }),
    [],
  );
  const hide = useCallback(() => setSaid(undefined), []);
  const value = useMemo(
    () => ({ said, waiting, say, sayAsked, fail, hide }),
    [said, waiting, say, sayAsked, fail, hide],
  );
  return <SpeechContext.Provider value={value}>{children}</SpeechContext.Provider>;
}

/** The agent finished: how many suggestions wait that did not before, and where. */
function Finished({ before }: { before: number }) {
  const { waiting = 0 } = useSay();
  const fresh = waiting - before;
  return fresh <= 0 ? (
    <Trans>The agent finished. It found nothing new.</Trans>
  ) : (
    <Trans>
      The agent finished.{" "}
      <Plural value={fresh} one="# new suggestion waits" other="# new suggestions wait" /> in{" "}
      <QueueLink />.
    </Trans>
  );
}

/** The line itself, at the foot of the main area. */
export function SayLine() {
  const { t } = useLingui();
  const { said, hide, fail } = useSay();
  if (said === undefined) return null;
  const { undo } = said;
  return (
    <div className="vt-say" id="vt-say" role={said.wrong ? "alert" : "status"}>
      <Icon name={said.wrong ? "alert" : "check-circle"} />
      <span className="grow">{said.text}</span>
      {undo !== undefined && (
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          onClick={() => {
            hide();
            undo().catch(fail);
          }}
        >
          <Trans>Undo</Trans>
        </button>
      )}
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Hide this message`}
        title={t`Hide`}
        onClick={hide}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

/** Where a suggestion waits, as every message of the agent's work says it. */
export function QueueLink() {
  return (
    <a href={HREF["review-queue"]}>
      <Trans>Suggested keywords</Trans>
    </a>
  );
}

/** A dialog with Cancel and one decision; it stays open, with the reason, when the decision is refused. */
export function VocabularyDialog({
  title,
  note,
  ok,
  danger = false,
  disabled = false,
  onOk,
  onClose,
  children,
}: {
  title: string;
  note?: ReactNode;
  ok: string;
  danger?: boolean;
  /** The decision cannot be made yet. */
  disabled?: boolean;
  onOk(): Promise<unknown>;
  onClose(): void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  return createPortal(
    <Modal title={title} className="kt-editor vt-dialog" onCancel={() => !busy && onClose()}>
      {note !== undefined && <p className="dialog-note">{note}</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || disabled) return;
          setBusy(true);
          setFailure(undefined);
          onOk().then(onClose, (reason: unknown) => {
            setFailure(messageOf(reason));
            setBusy(false);
          });
        }}
      >
        {children}
        <p className="notice is-error" role="alert" hidden={failure === undefined}>
          <Reason text={failure} />
        </p>
        <div className="dialog-actions">
          <button
            className="btn"
            type="button"
            data-autofocus={danger ? "" : undefined}
            disabled={busy}
            onClick={onClose}
          >
            <Trans>Cancel</Trans>
          </button>
          <button
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            type="submit"
            disabled={busy || disabled}
          >
            {ok}
          </button>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}

/** One radio of a dialog that asks which: a title and what it means. */
export function Choice({
  name,
  title,
  text,
  checked,
  onChoose,
}: {
  name: string;
  title: string;
  text: string;
  checked: boolean;
  onChoose(): void;
}) {
  return (
    <label className="choice">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        data-autofocus={checked ? "" : undefined}
      />
      <span>
        <b>{title}</b>
        <span className="meta">{text}</span>
      </span>
    </label>
  );
}

/** The agent reads references that have no keywords and suggests some; what it finds waits in the review queue. */
export function SuggestKeywords({
  libraryId,
  without,
  total,
  onClose,
}: {
  libraryId: string | null;
  /** How many references print no keyword, of how many there are. */
  without: number;
  total: number;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { sayAsked } = useSay();
  const [all, setAll] = useState(without === 0);
  return (
    <VocabularyDialog
      title={t`Suggest missing keywords`}
      ok={t`Start`}
      note={t`The agent reads references that have no keywords and suggests some, with the sentence each one comes from. They wait in Suggested keywords until you accept them.`}
      disabled={(all ? total : without) === 0}
      onClose={onClose}
      onOk={async () => {
        const { taskId, batch, remaining } = await bridge.request("keywords.infer.ask", {
          ...(libraryId === null ? {} : { libraryId }),
          ...(all ? { all } : {}),
        });
        sayAsked(
          <>
            <Trans>
              The agent is reading {plural(batch, { one: "# reference", other: "# references" })}.
              Its suggestions will wait in <QueueLink />.
            </Trans>{" "}
            {remaining > 0 &&
              t`${plural(remaining, { one: "# more is left for another time.", other: "# more are left for another time." })}`}
          </>,
          taskId,
        );
      }}
    >
      <div className="choices" role="radiogroup" aria-label={t`Which references`}>
        <Choice
          name="which"
          title={t`${plural(without, { one: "# reference without keywords", other: "# references without keywords" })}`}
          text={t`It reads their title and abstract, 25 references at a time.`}
          checked={!all}
          onChoose={() => setAll(false)}
        />
        <Choice
          name="which"
          title={t`${plural(total, { one: "The only reference", other: "All # references" })}`}
          text={t`Takes longer. It never repeats a suggestion you rejected.`}
          checked={all}
          onChoose={() => setAll(true)}
        />
      </div>
    </VocabularyDialog>
  );
}

/** *Import a vocabulary…*: the row every vocabulary page has in a menu, and the dialog it opens. */
export function useImportVocabulary(
  path: readonly Location[],
  /** The library the page shows; absent when it shows the project's or all of them. */
  libraryId: string | null | undefined,
): { readonly row: MenuAction; readonly dialog: ReactNode } {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  // The review queue holds the suggestions of one library, so a vocabulary is matched with the keywords of that one.
  const reviewed = path.find(isWritable);
  const reason =
    reviewed === undefined
      ? t`No library here can be changed`
      : libraryId == null || libraryId === reviewed.id
        ? undefined
        : t`Suggested keywords holds the suggestions for ${nameOf(reviewed)} only`;
  return {
    row: { label: t`Import a vocabulary…`, icon: "book-open", run: () => setOpen(true), reason },
    dialog: open && reviewed !== undefined && (
      <ImportVocabulary libraryId={reviewed.id} onClose={() => setOpen(false)} />
    ),
  };
}

/** The person chooses a published list of subjects in a file; what it says of their keywords waits in the queue. */
function ImportVocabulary({ libraryId, onClose }: { libraryId: string; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say } = useSay();
  const [file, setFile] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const choose = async () => {
    setFailure(undefined);
    try {
      if (!isDesktop()) throw new Error(t`Choosing a file needs the desktop app`);
      const picked = await desktop(bridge).request("dialog.chooseVocabulary", {});
      if (picked !== null) setFile(picked);
    } catch (reason) {
      setFailure(messageOf(reason));
    }
  };
  return (
    <VocabularyDialog
      title={t`Import a vocabulary`}
      ok={t`Look for matches`}
      note={t`A published list of subjects can show that two of your keywords mean the same. Your references keep their own keywords, and each match waits in Suggested keywords until you accept it.`}
      disabled={file === undefined}
      onClose={onClose}
      onOk={async () => {
        const { vocabulary, subjects, proposed } = await bridge
          .request("vocabulary.importFile", { path: file ?? "", libraryId })
          .catch((reason: unknown) => {
            throw refusalOf(reason).code === "not_a_vocabulary"
              ? new Error(
                  t`No subject could be read in this file. It has to be SKOS, or a table with a column for the name of each subject.`,
                )
              : reason;
          });
        const read = t`${vocabulary}: ${plural(subjects, { one: "# subject read", other: "# subjects read" })}`;
        say(
          proposed === 0 ? (
            <Trans>{read}. It suggests nothing new about your keywords.</Trans>
          ) : (
            <Trans>
              {read}, {plural(proposed, { one: "# suggestion", other: "# suggestions" })}. They wait
              in <QueueLink />.
            </Trans>
          ),
        );
      }}
    >
      <div className="vt-file">
        <button className="btn" type="button" data-autofocus="" onClick={() => void choose()}>
          <Icon name="folder-open" />
          <Trans>Choose a file…</Trans>
        </button>
        <span className="meta trunc" role="status" title={file}>
          {file === undefined ? t`No file chosen` : fileName(file)}
        </span>
      </div>
      <p className="field-help">
        <Trans>
          A SKOS file (.rdf, .ttl, .nt), or a table (.csv, .tsv) with the name of each subject and,
          if it has them, its code and its other names.
        </Trans>
      </p>
      <p className="notice is-error" role="alert" hidden={failure === undefined}>
        <Reason text={failure} />
      </p>
    </VocabularyDialog>
  );
}

/** What a page shows when its list is empty: why, and the one thing to do about it. */
export function EmptyList({
  children,
  action,
}: {
  children: ReactNode;
  action?:
    | {
        readonly label: string;
        readonly icon?: IconName;
        /** It needs the agent. */
        readonly agent?: true;
        readonly run: () => void;
      }
    | undefined;
}) {
  const Action = action?.agent ? AgentButton : "button";
  return (
    <div className="vt-empty">
      <p>{children}</p>
      {action !== undefined && (
        <Action className="btn" type="button" onClick={action.run}>
          {action.icon !== undefined && (
            <Icon name={action.icon} className={action.icon === "sparkle" ? "ico-agent" : ""} />
          )}
          {action.label}
        </Action>
      )}
    </div>
  );
}

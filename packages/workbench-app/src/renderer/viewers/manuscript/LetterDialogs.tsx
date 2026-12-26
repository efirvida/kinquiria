import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { Ask } from "../../ui/Ask";
import { dateText } from "../../ui/day";
import { Field } from "../../ui/Field";
import { clock } from "../../views/notebook/when";
import type { HostApi } from "../types";
import type { Versions } from "./useVersions";
import { useWork } from "./useWork";

/** The question both have, and its answer: the agent is asked in the conversation of the file, about the file as it is saved. */
function Draft({
  host,
  path,
  title,
  note,
  ready = true,
  send,
  onClose,
  children,
}: {
  host: HostApi;
  path: string;
  title: string;
  note: string;
  ready?: boolean;
  send(sessionId: string): Promise<unknown>;
  onClose(): void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const { busy, failure, run } = useWork(onClose);
  const ask = async () => {
    const blocked = await host.files.saveAll([path]);
    if (blocked !== undefined) throw new Error(blocked.reason || t`The file changed outside.`);
    await host.askWith(send);
    return true;
  };
  return (
    <Ask
      title={title}
      wide
      note={note}
      error={failure === undefined ? undefined : [t`The agent was not asked`, failure]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Ask the agent`,
          icon: "sparkle",
          look: "primary",
          busy: busy || !ready,
          run: () => run(ask),
        },
      ]}
    >
      {children}
    </Ask>
  );
}

/** The letter to the editor (files-manuscript.html #letter). */
export function LetterDialog({
  host,
  path,
  onClose,
}: {
  host: HostApi;
  path: string;
  onClose(): void;
}) {
  const { t } = useLingui();
  /** Nothing until the person types: then it is the journal of the rules they chose in the check, when there is one. */
  const [typed, setTyped] = useState<string>();
  const [known, setKnown] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    let here = true;
    host.request("submission.get", { path }).then(
      ({ rules, chosenRules }) =>
        here && setKnown(rules.find(({ id }) => id === chosenRules)?.name ?? ""),
      // The person can write the name all the same.
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [host, path]);
  const journal = (typed ?? known).trim();
  return (
    <Draft
      host={host}
      path={path}
      title={t`Letter to the editor`}
      note={t`The agent writes a draft from your manuscript. You decide whether to keep it.`}
      onClose={onClose}
      send={(sessionId) =>
        host.request("submission.letter", {
          sessionId,
          path,
          text:
            journal === ""
              ? t`Write the letter to the editor.`
              : t`Write the letter to the editor of ${journal}.`,
          ...(journal === "" ? {} : { journal }),
          ...(note.trim() === "" ? {} : { note: note.trim() }),
        })
      }
    >
      <Field label={t`Journal`}>
        {(id) => (
          <input
            className="input"
            id={id}
            data-autofocus=""
            maxLength={200}
            value={typed ?? known}
            onChange={(event) => setTyped(event.target.value)}
          />
        )}
      </Field>
      <Field label={t`What should the editor know?`}>
        {(id) => (
          <textarea
            className="textarea"
            id={id}
            rows={2}
            maxLength={2000}
            placeholder={t`Optional`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </Draft>
  );
}

const NONE = "";

/** The answer to the reviewers (files-manuscript.html #answer). */
export function AnswerDialog({
  host,
  path,
  versions,
  onClose,
}: {
  host: HostApi;
  path: string;
  versions: Versions;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [comments, setComments] = useState("");
  // Only a version with a name has the whole manuscript, and not one of its files.
  const named = versions.days.flatMap(({ rows }) => rows.filter((row) => row.named));
  const [chosen, setChosen] = useState<string>();
  const since = chosen ?? (named.find(({ own }) => own) ?? named[0])?.id ?? NONE;
  return (
    <Draft
      host={host}
      path={path}
      title={t`Answer the reviewers`}
      note={t`The agent drafts an answer to each point. You decide whether to keep it.`}
      ready={comments.trim() !== ""}
      onClose={onClose}
      send={(sessionId) =>
        host.request("submission.answer", {
          sessionId,
          path,
          text: t`Answer the reviewers.`,
          comments,
          ...(since === NONE ? {} : { since }),
        })
      }
    >
      <Field label={t`What the reviewers wrote`}>
        {(id) => (
          <textarea
            className="textarea"
            id={id}
            rows={8}
            data-autofocus=""
            placeholder={t`Paste all their comments here`}
            value={comments}
            onChange={(event) => setComments(event.target.value)}
          />
        )}
      </Field>
      <Field label={t`Changes since`}>
        {(id) => (
          <select
            className="select"
            id={id}
            disabled={named.length === 0}
            value={since}
            onChange={(event) => setChosen(event.target.value)}
          >
            {named.map(({ id: version, title, at }) => {
              const when = new Date(at);
              return (
                <option key={version} value={version}>
                  {[title, dateText(when, new Date()), clock(when)].join(", ")}
                </option>
              );
            })}
            <option value={NONE}>
              {named.length === 0 ? t`No version has a name yet` : t`None`}
            </option>
          </select>
        )}
      </Field>
    </Draft>
  );
}

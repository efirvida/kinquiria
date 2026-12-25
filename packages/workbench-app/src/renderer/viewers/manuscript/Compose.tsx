import type { TextAnchor } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { useHasModel } from "../../ui/AgentModel";
import { KIND_NAMES, KINDS } from "./commentKinds";
import { initialsOf, type People } from "./people";
import { Failure } from "./ReviewCard";
import { When } from "./SuggestionCard";
import type { Comment } from "./types";
import { Writing } from "./Writing";

/** The words a new comment is on. */
export interface Commented {
  readonly anchor: TextAnchor;
  readonly line: number;
}

/** A new comment on the chosen words (files-manuscript.html #comment). */
export function Compose({
  on,
  people,
  onPost,
  onCancel,
}: {
  on: Commented;
  people: People;
  onPost(text: string, kind: Comment["kind"]): Promise<void>;
  onCancel(): void;
}) {
  const { t, i18n } = useLingui();
  const hasModel = useHasModel();
  const id = useId();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Comment["kind"]>("comment");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { line } = on;
  const post = async () => {
    if (text.trim() === "") return setMissing(true);
    if (busy) return;
    setBusy(true);
    try {
      await onPost(text.trim(), kind);
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <article className="comment ms-compose by-3" aria-label={t`New comment on line ${line}`}>
      <header className="comment-head">
        <span className="avatar avatar-sm" aria-hidden="true">
          {initialsOf(people.you)}
        </span>
        <span className="who">
          <Trans>New comment</Trans>
        </span>
        <When line={line} />
      </header>
      <blockquote className="quote">{on.anchor.exact}</blockquote>
      <Writing
        rows={3}
        text={text}
        onText={(next) => {
          setText(next);
          setMissing(false);
        }}
        names={people.names}
        missing={missing}
        label={t`Comment`}
        placeholder={
          hasModel ? t`Write a comment. @ mentions a person or the agent.` : t`Write a comment.`
        }
        onSend={() => void post()}
        onCancel={onCancel}
      />
      <div className="ms-who">
        <label className="sr-only" htmlFor={id}>
          <Trans>Kind</Trans>
        </label>
        <select
          className="select"
          id={id}
          value={kind}
          onChange={(event) => setKind(event.target.value as Comment["kind"])}
        >
          {KINDS.map((one) => (
            <option key={one} value={one}>
              {i18n._(KIND_NAMES[one])}
            </option>
          ))}
        </select>
      </div>
      <p className="note">
        <Trans>
          Kept with the project, not in the .tex. It does not go along if you send only the folder
          of the paper.
        </Trans>
      </p>
      {failure !== undefined && <Failure text={failure} />}
      <div className="card-actions" style={{ display: "flex" }}>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={busy}
          onClick={() => void post()}
        >
          <Trans context="to write one">Comment</Trans>
        </button>
        <button className="btn btn-sm" type="button" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <span className="meta">Ctrl+Enter</span>
      </div>
    </article>
  );
}

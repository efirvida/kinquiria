import { useId, useState } from "react";
import { useAskedHere } from "../../shell/asked";
import { Icon } from "../../ui/Icon";
import { Unavailable } from "../../ui/Unavailable";
import { DialogRemember } from "./DialogRemember";
import type { Answer, OpenDialog } from "./types";

/** A question from the agent. A confirmation that offers to be remembered (ADR-0052) is its own card. */
export function DialogCard(props: {
  dialog: OpenDialog;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  useAskedHere(props.dialog.dialogId);
  const request = props.dialog.request;
  return request.kind === "confirm" && request.remember !== undefined ? (
    <DialogRemember {...props} />
  ) : (
    <PlainDialogCard {...props} />
  );
}

/** A question from the agent, answered by a person. A confirmation is teal: it is their decision. */
function PlainDialogCard({
  dialog,
  busy,
  onAnswer,
}: {
  dialog: OpenDialog;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  const request = dialog.request;
  const title = useId();
  const field = useId();
  const [value, setValue] = useState(() => {
    if (request.kind === "select") return request.options[0] ?? "";
    if (request.kind === "editor") return request.prefill ?? "";
    return "";
  });

  return (
    <fieldset className="dialog is-inline" aria-labelledby={title}>
      <div className="dialog-head">
        <Icon name={request.kind === "confirm" ? "check-circle" : "comment"} size="lg" />
        <div>
          <h3 className="dialog-title" id={title}>
            {request.title}
          </h3>
          <p className="dialog-note">
            {request.kind === "confirm" ? "Needs your confirmation." : "Needs your answer."}
          </p>
        </div>
      </div>
      {request.kind === "confirm" ? (
        <>
          <p className="dialog-message">{request.message}</p>
          <Unavailable title="What it asks about">
            The request carries a title and a message only, not the items.
          </Unavailable>
          <div className="dialog-actions">
            <button className="btn" type="button" disabled={busy} onClick={() => onAnswer(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => onAnswer(true)}
            >
              <Icon name="check" />
              Confirm
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="dialog-field">
            <label className="dialog-label" htmlFor={field}>
              Your answer
            </label>
            {request.kind === "select" && (
              <select
                className="select"
                id={field}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              >
                {request.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            )}
            {request.kind === "input" && (
              <input
                className="input"
                id={field}
                value={value}
                placeholder={request.placeholder}
                onChange={(event) => setValue(event.target.value)}
              />
            )}
            {request.kind === "editor" && (
              <textarea
                className="textarea"
                id={field}
                rows={6}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            )}
          </div>
          <div className="dialog-actions">
            <button className="btn" type="button" disabled={busy} onClick={() => onAnswer(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => onAnswer(value)}
            >
              <Icon name="check" />
              Answer
            </button>
          </div>
        </>
      )}
    </fieldset>
  );
}

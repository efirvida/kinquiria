import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { useOnScreen } from "../../shell/on-screen";
import { Icon } from "../../ui/Icon";
import { DialogRemember } from "./DialogRemember";
import { permissionWords } from "./permission-words";
import type { Answer, OpenDialog } from "./types";

/** What the agent asks. A confirmation that offers to be remembered (ADR-0052) is its own card. */
export function DialogCard(props: {
  dialog: OpenDialog;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  useOnScreen(props.dialog.dialogId);
  const request = props.dialog.request;
  if (request.kind === "confirm")
    return request.remember !== undefined ? (
      <DialogRemember {...props} />
    ) : (
      <Permission request={request} {...props} />
    );
  return <Question {...props} request={request} />;
}

type Confirm = Extract<OpenDialog["request"], { kind: "confirm" }>;
type Next = "ask" | "session" | "project";

/** "May the agent …?": what it wants to do, denied or allowed by the person, now and, if they say so, the next time. */
function Permission({
  request,
  busy,
  onAnswer,
}: {
  request: Confirm;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [next, setNext] = useState<Next>("ask");
  const { title, note } = permissionWords(request);
  const { permission } = request;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the card as a section with role="group"
    <section className="dialog is-inline" role="group" aria-labelledby={id}>
      <div className="dialog-head">
        <Icon name="lock" />
        <div>
          <h2 className="dialog-title" id={id}>
            {title}
          </h2>
          {note !== "" && <p className="dialog-note is-lines">{note}</p>}
        </div>
      </div>
      {permission?.kind === "command" && (
        <pre className="ag-command">
          <code>{permission.command}</code>
        </pre>
      )}
      {permission !== undefined && (
        <div className="dialog-field ag-remember">
          <label className="field-label" htmlFor={`${id}-next`}>
            <Trans>Next time</Trans>
          </label>
          <select
            className="select"
            id={`${id}-next`}
            value={next}
            disabled={busy}
            onChange={(event) => setNext(event.target.value as Next)}
          >
            <option value="ask">{t`Ask every time`}</option>
            <option value="session">
              {
                {
                  command: t`Allow this command in this session`,
                  site: t`Allow this site in this session`,
                  analyses: t`Allow it in this session`,
                }[permission.kind]
              }
            </option>
            {permission.kind === "site" && (
              <option value="project">{t`Always allow this site in this project`}</option>
            )}
          </select>
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={busy} onClick={() => onAnswer(false)}>
          <Trans>Deny</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy}
          onClick={() =>
            onAnswer(next === "ask" ? true : { approved: true, remember: { scope: next } })
          }
        >
          <Trans>Allow</Trans>
        </button>
      </div>
    </section>
  );
}

/** A question: one of the answers the agent offers, or the person's own words; or the agent decides. */
function Question({
  request,
  busy,
  onAnswer,
}: {
  request: Exclude<OpenDialog["request"], { kind: "confirm" }>;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const options = request.kind === "select" ? request.options : [];
  const [choice, setChoice] = useState(options[0] ?? "");
  const [own, setOwn] = useState(request.kind === "editor" ? (request.prefill ?? "") : "");
  const answer = own.trim() === "" ? choice : own.trim();
  const field = {
    id: `${id}-own`,
    value: own,
    onChange: (event: { target: { value: string } }) => setOwn(event.target.value),
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the card as a section with role="group"
    <section className="dialog is-inline" role="group" aria-labelledby={`${id}-title`}>
      <div className="dialog-head">
        <Icon name="comment" />
        <div>
          <h2 className="dialog-title" id={`${id}-title`}>
            {request.title}
          </h2>
        </div>
      </div>
      {options.length > 0 && (
        <div className="choices" role="radiogroup" aria-labelledby={`${id}-title`}>
          {options.map((option) => (
            <label className="choice" key={option}>
              <input
                type="radio"
                name={id}
                checked={choice === option}
                onChange={() => setChoice(option)}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
      )}
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-own`}>
          {options.length > 0 ? t`Or answer in your words` : t`Your answer`}
        </label>
        {request.kind === "editor" ? (
          <textarea className="textarea" rows={6} {...field} />
        ) : (
          <input
            className="input"
            placeholder={request.kind === "input" ? request.placeholder : undefined}
            {...field}
          />
        )}
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={busy} onClick={() => onAnswer(null)}>
          <Trans>You decide</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || answer === ""}
          onClick={() => onAnswer(answer)}
        >
          <Trans>Answer</Trans>
        </button>
      </div>
    </section>
  );
}

import { Fragment, useId, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import {
  changeRows,
  codeRows,
  decision,
  diffLabel,
  type Offer,
  type Request,
  type Scope,
} from "./remember-rows";
import type { Answer, OpenDialog } from "./types";

/**
 * The confirmation of an agent edit or run of a notebook cell (ADR-0052), as the approved mockup draws it
 * (docs/design/mockups/notebook-agent-confirm.html, `.ask-card`): the code or the change, "Don't ask again",
 * where to remember it, Deny and Allow. Only requests that offer `remember` come here; every other
 * confirmation stays the plain card.
 */
const SCOPES: readonly { value: Scope; label: string }[] = [
  { value: "notebook", label: "This notebook" },
  { value: "project", label: "This project" },
  { value: "everywhere", label: "Everywhere" },
];

export function DialogRemember({
  dialog,
  busy,
  onAnswer,
}: {
  dialog: OpenDialog;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  const request = dialog.request as Request;
  const offer = request.remember as Offer;
  const title = useId();
  const group = useId();
  const info = useRequest("app.info", {});
  const [remember, setRemember] = useState(false);
  const [scope, setScope] = useState<Scope>("notebook");
  const rows =
    offer.kind === "run" ? codeRows(offer.after) : changeRows(offer.before ?? "", offer.after);
  const run = offer.kind === "run";
  const where = info.data?.projectName;

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a section with role="group" */}
      <section className="dialog is-inline ask-card" role="group" aria-labelledby={title}>
        <div className="dialog-head">
          <Icon name="file-code" size="lg" />
          <div>
            <h3 className="dialog-title" id={title}>
              {run ? (
                <>
                  Run the agent’s cell in <code>{offer.notebook}</code>?
                </>
              ) : (
                <>
                  Change {offer.cell} of <code>{offer.notebook}</code>?
                </>
              )}
            </h3>
            <p className="dialog-note">
              {run
                ? `Needs your confirmation. The agent asks to run this cell${where === undefined ? "" : ` in ${where}`}; it does not run until you allow it.`
                : "Needs your confirmation. The agent proposes this change; the cell is not touched until you allow it."}
            </p>
          </div>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group" */}
        <div className="diff" role="group" aria-label={diffLabel(offer, rows)}>
          {rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are a fixed rendering of the request
            <span className="ctx" key={index}>
              <span className="gutter" aria-hidden="true">
                {row.sign === " " ? "" : row.sign}
              </span>
              {row.parts.map((part, at) => {
                const key = `${index}-${at}`;
                if (part.mark !== true)
                  return row.sign === " " && part.text.startsWith("#") ? (
                    <span className="c" key={key}>
                      {part.text}
                    </span>
                  ) : (
                    <Fragment key={key}>{part.text}</Fragment>
                  );
                return row.sign === "-" ? (
                  <del className="tc by-agent" key={key}>
                    {part.text}
                  </del>
                ) : (
                  <ins className="tc by-agent" key={key}>
                    {part.text}
                  </ins>
                );
              })}
            </span>
          ))}
        </div>
        <label className="ask-remember">
          <input
            type="checkbox"
            checked={remember}
            disabled={busy}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>Don’t ask again</span>
        </label>
        <div
          className="choices ask-scope"
          role="radiogroup"
          aria-label={
            run ? "Where running cells is remembered" : "Where editing cells is remembered"
          }
        >
          {SCOPES.map((option) => (
            <label className="choice" key={option.value}>
              <input
                type="radio"
                name={group}
                value={option.value}
                checked={remember && scope === option.value}
                disabled={busy || !remember}
                onChange={() => setScope(option.value)}
              />
              <span>
                <b>{option.label}</b>
              </span>
            </label>
          ))}
        </div>
        <div className="dialog-actions">
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => onAnswer(decision(false, remember, scope))}
          >
            Deny
          </button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => onAnswer(decision(true, remember, scope))}
          >
            <Icon name={run ? "play" : "pencil"} />
            {run ? "Allow run" : "Allow edit"}
          </button>
        </div>
      </section>
      <p className="meta">
        Edits and runs are remembered separately: allowing one does not allow the other.
      </p>
    </>
  );
}

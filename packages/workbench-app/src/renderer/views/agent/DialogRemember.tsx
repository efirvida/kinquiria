import { plural, t as say } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useId, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import {
  cellNumber,
  changeRows,
  codeRows,
  decision,
  documentOf,
  type Offer,
  type Request,
  type Scope,
} from "./remember-rows";
import type { Answer, OpenDialog } from "./types";

/** The question, by what it is about: a cell of a notebook, a script, or some lines of one. */
function questionOf(offer: Offer): string {
  const run = offer.kind === "run";
  const name = documentOf(offer);
  if (offer.script === undefined) {
    const cell = cellOf(offer);
    return run ? say`Run ${cell} of ${name}?` : say`Change ${cell} of ${name}?`;
  }
  const { from, to } = offer.script;
  if (from === undefined || to === undefined) return run ? say`Run ${name}?` : say`Change ${name}?`;
  if (from === to)
    return run ? say`Run line ${from} of ${name}?` : say`Change line ${from} of ${name}?`;
  return run
    ? say`Run lines ${from} to ${to} of ${name}?`
    : say`Change lines ${from} to ${to} of ${name}?`;
}

/** Under the question: where it would run, or how much changes. */
function noteOf(offer: Offer, environment: string | undefined, changed: number): string {
  const script = offer.script !== undefined;
  if (offer.kind === "edit") {
    const lines = plural(changed, { one: "One line changes.", other: "# lines change." });
    return `${lines} ${script ? say`Nothing runs.` : say`The cell does not run.`}`;
  }
  if (script)
    return environment === undefined
      ? say`It runs in the console, with your own permissions.`
      : say`It runs in the console, in ${environment}, with your own permissions.`;
  return environment === undefined
    ? say`It runs with your own permissions.`
    : say`It runs in ${environment}, with your own permissions.`;
}

/** What a script's answer did. The whole file is named; lines are too, since only they run or change. */
function scriptAnswered(offer: Offer): string {
  const name = documentOf(offer);
  if (offer.kind === "run") return say`Allowed. ${name} is running.`;
  const { from, to } = offer.script ?? {};
  return from === undefined || to === undefined
    ? say`Allowed.`
    : from === to
      ? say`Allowed. Line ${from} has changed; undo it with Ctrl+Z.`
      : say`Allowed. Lines ${from} to ${to} have changed; undo it with Ctrl+Z.`;
}

/** The cell a request is about, as a person names it. */
const cellOf = (offer: Offer): string => {
  const number = cellNumber(offer);
  return number === undefined ? offer.cell : say`cell ${number}`;
};

/** What the answer did, for the line that takes the card's place. */
export function answeredWords(offer: Offer, allowed: boolean): string {
  if (!allowed) return say`Denied. Nothing was done, and the agent knows.`;
  if (offer.script !== undefined) return scriptAnswered(offer);
  const number = cellNumber(offer);
  if (number === undefined) return say`Allowed.`;
  return offer.kind === "run"
    ? say`Allowed. Cell ${number} is running.`
    : say`Allowed. Cell ${number} has changed; undo it with Z.`;
}

/**
 * The agent asks to run or change a notebook cell (ADR-0052; notebook.html#ask and #ask-edit, `.ask-card`) or a script (ADR-0073;
 * analysis.html, the same states): the code or the change,
 * Deny and Allow, and "Don't ask again" with the place where that answer holds. Only requests that offer `remember` come here; every
 * other confirmation stays the plain card.
 */
export function DialogRemember({
  dialog,
  busy,
  onAnswer,
}: {
  dialog: OpenDialog;
  busy: boolean;
  onAnswer(answer: Answer): void;
}) {
  const { t } = useLingui();
  const request = dialog.request as Request;
  const offer = request.remember as Offer;
  const title = useId();
  const environments = useRequest("environments.status", {});
  const [remember, setRemember] = useState(false);
  const [scope, setScope] = useState<Scope>("notebook");
  const run = offer.kind === "run";
  const rows = run ? codeRows(offer.after) : changeRows(offer.before ?? "", offer.after);
  const script = offer.script !== undefined;
  const name = documentOf(offer);
  /** The whole file is in the editor: its name and its length say what would run. */
  const file = run && script && offer.script?.from === undefined ? offer.script : undefined;
  const count = file?.lines ?? 0;
  const environment = environments.data?.default;
  const changed = Math.max(
    rows.filter((row) => row.sign === "-").length,
    rows.filter((row) => row.sign === "+").length,
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a section with role="group"
    <section className="dialog is-inline ask-card" role="group" aria-labelledby={title}>
      <h3 className="dialog-title" id={title}>
        {questionOf(offer)}
      </h3>
      <p className="dialog-note">{noteOf(offer, environment, changed)}</p>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group" */}
      <div
        className="diff"
        role="group"
        aria-label={
          file !== undefined ? t`What would run` : run ? t`The code that would run` : t`The change`
        }
      >
        {file !== undefined && `${name}, ${plural(count, { one: "# line", other: "# lines" })}`}
        {(file === undefined ? rows : []).map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are a fixed rendering of the request
          <span className="ctx" key={index}>
            {!run && (
              <span className="gutter" aria-hidden="true">
                {row.sign === " " ? "" : row.sign === "-" ? "−" : row.sign}
              </span>
            )}
            {row.parts.map((part, at) => {
              const key = `${index}-${at}`;
              if (part.mark !== true)
                return row.sign === " " && part.text.trimStart().startsWith("#") ? (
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
      <div className="ask-row">
        <label className="ask-remember">
          <input
            type="checkbox"
            checked={remember}
            disabled={busy}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>
            {script
              ? run
                ? t`Don’t ask again to run scripts`
                : t`Don’t ask again to change scripts`
              : run
                ? t`Don’t ask again to run cells`
                : t`Don’t ask again to change cells`}
          </span>
        </label>
        {remember && (
          <select
            className="select"
            aria-label={t`Where the answer is remembered`}
            value={scope}
            disabled={busy}
            onChange={(event) => setScope(event.target.value as Scope)}
          >
            <option value="notebook">{script ? t`in this script` : t`in this notebook`}</option>
            <option value="project">{t`in this project`}</option>
            <option value="everywhere">{t`everywhere`}</option>
          </select>
        )}
      </div>
      <div className="dialog-actions">
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() => onAnswer(decision(false, remember, scope))}
        >
          <Trans>Deny</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy}
          onClick={() => onAnswer(decision(true, remember, scope))}
        >
          <Trans>Allow</Trans>
        </button>
      </div>
    </section>
  );
}

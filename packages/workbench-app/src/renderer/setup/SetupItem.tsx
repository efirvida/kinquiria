import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import {
  percentOf,
  type Readiness,
  type SetupId,
  type SetupWords,
  setupState,
  setupText,
  setupWords,
} from "./setup-items";
import type { Setup } from "./useSetup";

/** The question before a download (ADR-0061 and ADR-0066, amendments of 2026-12-23): nothing is fetched before the answer. */
function DownloadQuestion({
  words,
  onNo,
  onYes,
}: {
  words: SetupWords;
  onNo(): void;
  onYes(choice?: string): void;
}) {
  const { name, what, after, facts, choices } = words;
  const [picked, setPicked] = useState(
    () => (choices?.find((choice) => !choice.here) ?? choices?.[0])?.id,
  );
  const choice = choices?.find(({ id }) => id === picked);
  const size = choice?.size ?? facts?.size;
  const { t } = useLingui();
  // Over everything, also over the assistant it may have been asked from.
  return createPortal(
    <Modal
      title=""
      className="is-modal set-dialog"
      labelledBy="ask-title"
      describedBy="ask-what"
      onCancel={onNo}
    >
      <h2 className="dialog-title" id="ask-title">
        <Trans>Download {name}?</Trans>
      </h2>
      <p className="dlg-text" id="ask-what">
        {what}
      </p>
      {choices && (
        <div className="choices" role="radiogroup" aria-label={t`Which model`}>
          <p className="meta">
            <Trans>
              The best first. Our test: 260 questions about 50 papers, and whether the answer was
              among the first five passages found.
            </Trans>
          </p>
          {choices.map(({ id, name, why, meta, here }, at) => (
            <label className="choice" key={id}>
              <input
                type="radio"
                name="setup-choice"
                checked={picked === id}
                disabled={here}
                onChange={() => setPicked(id)}
              />
              <span>
                <b>{name}</b>
                {here ? (
                  <span className="tag">
                    <Trans>In use</Trans>
                  </span>
                ) : (
                  at === 0 && (
                    <span className="tag">
                      <Trans>Recommended</Trans>
                    </span>
                  )
                )}
                <span className="meta">{why}</span>
                <span className="meta">{meta}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {facts && (
        <dl className="ask-facts">
          <div>
            <dt>
              <Trans>From</Trans>
            </dt>
            <dd>{facts.from}</dd>
          </div>
          <div>
            <dt>
              <Trans>Download</Trans>
            </dt>
            <dd>
              <Trans>about {size}</Trans>
            </dd>
          </div>
          {facts.disk !== undefined && (
            <div>
              <dt>
                <Trans>On disk</Trans>
              </dt>
              <dd>
                <Trans>about {facts.disk}</Trans>
              </dd>
            </div>
          )}
        </dl>
      )}
      <p className="meta">
        <Trans>
          It is kept in the application’s own folder, needs no administrator rights, and is checked
          before it is used. You can remove it in Settings.
        </Trans>{" "}
        {after}
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onNo}>
          <Trans>Not now</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          data-autofocus=""
          onClick={() => onYes(picked)}
        >
          <Icon name="download" />
          <Trans>Download</Trans>
        </button>
      </div>
    </Modal>,
    document.body,
  );
}

/** One thing the application can download, in any state: the row of Welcome and of Settings (setup-items.js of the mockups). */
export function SetupItem({
  id,
  on,
  setup,
  title,
  ready,
  install,
  className,
  offer,
}: {
  id: SetupId;
  on: Readiness;
  setup: Setup;
  /** What the page calls it; default the item's own title. */
  title?: string;
  /** What the page knows of a copy that is here, instead of where it is kept. */
  ready?: ReactNode;
  /** In a list of tools: what it is for, in a few words, and "Install…" for its button. */
  install?: string;
  className?: string;
  /** Where it is offered and not listed: the person does not want it there. A copy that is here cannot be removed there. */
  offer?: { readonly why: string; onLater(): void };
}) {
  const { t } = useLingui();
  const [asking, setAsking] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  /** The button that was pressed goes away with its state: the focus stays on the row. */
  const pressed = useRef(false);
  const task = setup.task(id);
  const state = setupState(id, on, task);
  const words = setupWords(id, on);
  const { name } = words;
  const label = title ?? words.title;
  const percent = percentOf(task);
  const refused = setup.refused[id];
  // biome-ignore lint/correctness/useExhaustiveDependencies: the new state is the reason to move the focus.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    row.current?.querySelector<HTMLElement>("button")?.focus();
  }, [state]);
  /** What the person chose, to try the same one again. */
  const chosen = useRef<string>(undefined);
  const act = (what: "download" | "cancel" | "remove") => {
    pressed.current = true;
    if (what === "download") setup.download(id, chosen.current);
    else setup[what](id);
  };
  const bad = {
    failed: { icon: "alert", text: t`Not downloaded` },
    mismatch: { icon: "alert", text: t`Not installed` },
    offline: { icon: "link-off", text: t`No network` },
  } as const;
  const head = state in bad ? bad[state as keyof typeof bad] : undefined;
  return (
    <li className={className} data-setup={id} data-state={state} ref={row}>
      <div className="grow">
        <p className="row-title">{label}</p>
        {head && (
          <p className={`st st-sm ${state === "offline" ? "is-off" : "is-error"}`} role="alert">
            <Icon name={head.icon} />
            {head.text}
          </p>
        )}
        <p className="meta">
          {(state === "ready" && ready) ||
            (state === "missing" && (install ?? offer?.why)) ||
            setupText(state, words, task)}
        </p>
        {refused !== undefined && (
          <p className="warn-line" role="alert">
            <Icon name="alert" />
            <span>{refused}</span>
          </p>
        )}
        {state === "downloading" && (
          <div className="tool-prog">
            <span
              className="progress"
              role="progressbar"
              aria-label={t`Download of ${name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span style={{ width: `${percent}%` }} />
            </span>
            <span className="tnum">{percent} %</span>
          </div>
        )}
      </div>
      <div className="acts">
        {state === "missing" ? (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={install === undefined ? t`Download ${name}…` : t`Install ${label}`}
            aria-disabled={words.facts === undefined || undefined}
            title={
              words.facts === undefined ? t`There is no download for this computer` : undefined
            }
            onClick={() => words.facts !== undefined && setAsking(true)}
          >
            <Icon name="download" />
            {install === undefined ? <Trans>Download…</Trans> : <Trans>Install…</Trans>}
          </button>
        ) : state === "downloading" ? (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={t`Cancel the download of ${name}`}
            onClick={() => act("cancel")}
          >
            <Trans>Cancel</Trans>
          </button>
        ) : head ? (
          <button className="btn btn-sm" type="button" onClick={() => act("download")}>
            <Icon name="refresh" />
            <Trans>Try again</Trans>
          </button>
        ) : (
          <span className="st is-on">
            <Icon name="check-circle" />
            <Trans>Ready</Trans>
          </span>
        )}
        {offer !== undefined && state === "missing" && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={offer.onLater}>
            <Trans>Not now</Trans>
          </button>
        )}
        {state === "ready" && offer === undefined && (words.choices?.length ?? 0) > 1 && (
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-label={t`Change ${name}…`}
            onClick={() => setAsking(true)}
          >
            <Trans>Change…</Trans>
          </button>
        )}
        {state === "ready" && offer === undefined && (
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-label={t`Remove ${name}`}
            onClick={() => act("remove")}
          >
            <Trans>Remove</Trans>
          </button>
        )}
      </div>
      {asking && (
        <DownloadQuestion
          words={words}
          onNo={() => setAsking(false)}
          onYes={(choice) => {
            setAsking(false);
            chosen.current = choice;
            act("download");
          }}
        />
      )}
    </li>
  );
}

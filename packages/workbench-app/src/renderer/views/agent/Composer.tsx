import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { NeedsModel, useAgentModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { AttachButton, AttachedList, useAttached } from "./Attach";
import { LEVELS, ModelPick, useThinkingWords } from "./ModelPick";
import type { AttachedFile, Mention, MessageExtras } from "./types";
import { type MentionRow, useMentions } from "./useMentions";
import type { ModelChoice, Models } from "./useModels";

/** The model of the next message, and what a change of it does. */
export interface ModelControl {
  readonly models: Models;
  onChoose(choice: ModelChoice): void;
}

/** The list of models under the box of a dock: which one answers this conversation. */
function ModelSelect({
  id,
  control,
  disabled,
}: {
  id: string;
  control: ModelControl;
  /** Why it cannot be changed now. */
  disabled: string | undefined;
}) {
  const { t } = useLingui();
  const { all, now, asking, nameOf } = control.models;
  const keyOf = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;
  const value = now === undefined ? "" : keyOf(now.model);
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {t`Model`}
      </label>
      <select
        className="select"
        id={id}
        value={value}
        title={disabled}
        disabled={disabled !== undefined}
        onChange={(event) => {
          const chosen = all.find((model) => keyOf(model) === event.target.value);
          if (chosen === undefined) return;
          const { provider, id: model, family } = chosen;
          control.onChoose({
            model: { provider, id: model, family },
            thinking: now?.thinking ?? "medium",
          });
        }}
      >
        {!all.some((model) => keyOf(model) === value) && (
          <option value={value}>
            {now !== undefined
              ? nameOf(now.model.id)
              : asking
                ? t`Checking the agent…`
                : t`No model chosen`}
          </option>
        )}
        {all.map((model) => (
          <option key={keyOf(model)} value={keyOf(model)}>
            {model.label}
          </option>
        ))}
      </select>
    </>
  );
}

/** How long that model thinks, where the dock's page draws it (files-shell.js). */
function ThinkingSelect({
  id,
  control,
  disabled,
}: {
  id: string;
  control: ModelControl;
  disabled: string | undefined;
}) {
  const { t } = useLingui();
  const words = useThinkingWords();
  const { now } = control.models;
  const value = now?.thinking ?? "medium";
  const why = disabled ?? (now === undefined ? t`Choose a model first.` : undefined);
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {t`Thinking level`}
      </label>
      <select
        className="select"
        id={id}
        value={value}
        title={why}
        disabled={why !== undefined}
        onChange={(event) => {
          const thinking = event.target.value as ModelChoice["thinking"];
          if (now !== undefined) control.onChoose({ model: now.model, thinking });
        }}
      >
        {(LEVELS.includes(value) ? LEVELS : [...LEVELS, value]).map((level) => {
          const how = words(level);
          return (
            <option key={level} value={level}>
              {t`Thinking: ${how}`}
            </option>
          );
        })}
      </select>
    </>
  );
}

/** The "@…" being typed at the caret. */
const NAMING = /@([^@\s]*)$/;

interface ComposerProps {
  /** Where it is: the Agent page, the page of a new session, a dock (`plain`: with nothing but Send), or in the place of a `message` that is written again. */
  place: "page" | "start" | "dock" | "plain" | "message";
  disabled?: boolean;
  /** The agent is busy: sending waits. */
  working?: boolean;
  /** It answers from the person's sources (ADR-0029): the box is "Ask your sources". */
  grounded?: boolean;
  /** The button that says what a new session answers from. */
  onlyMySources?: { readonly on: boolean; turn(on: boolean): void };
  /** What can be done here by hand, said where there is no model. */
  byHand?: ReactNode;
  /** What the message is about, over the box, or `inside` it. */
  about?: ReactNode;
  inside?: ReactNode;
  label?: string;
  placeholder?: string;
  model?: ModelControl;
  /** A dock that also draws how long the model thinks. */
  thinking?: boolean;
  /** "@" opens the list of what can be named. */
  naming?: boolean;
  /** Words another control puts in the box; a new object each time. */
  draft?: { readonly text: string } | undefined;
  /** Put the caret in the box; a new object asks again. */
  focus?: object | undefined;
  /** What the box begins with, when a message is written again. */
  begin?: { readonly text: string; readonly files: readonly AttachedFile[] };
  /** Leaves the box without sending. */
  onCancel?(): void;
  /** Resolves true when the message was taken, so that the box can be emptied. */
  onSend(text: string, extras: MessageExtras): Promise<boolean>;
}

/**
 * The message box. Enter sends and Shift+Enter makes a new line; "@" names something of the project. When it is
 * disabled, the reason is its accessible description: the text of `reasonId`, already on the page.
 *
 * With no model there is no box: its place says that the agent needs one, and where to set it up.
 */
export function Composer(props: ComposerProps) {
  const agent = useAgentModel();
  if (agent.state === "unknown") return null;
  if (agent.state === "none") {
    const notice = <NeedsModel>{props.byHand}</NeedsModel>;
    return props.place === "dock" || props.place === "plain" ? (
      <div className="composer">{notice}</div>
    ) : (
      <div className="s-composer">
        <div className="col">{notice}</div>
      </div>
    );
  }
  return <Box {...props} cannot={agent.state === "blocked" ? agent.why : undefined} />;
}

function Box({
  place,
  disabled: off = false,
  working = false,
  grounded = false,
  onlyMySources,
  about,
  inside,
  label,
  placeholder,
  model,
  thinking = false,
  naming = false,
  draft,
  focus,
  begin,
  cannot,
  onCancel,
  onSend,
}: ComposerProps & {
  /** Why the model cannot be used now, in words. */
  cannot: string | undefined;
}) {
  const disabled = off || cannot !== undefined;
  const reasonId = useId();
  const { t } = useLingui();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(begin?.text ?? "");
  const [named, setNamed] = useState<readonly Mention[]>([]);
  const attached = useAttached(begin?.files);
  /** The boxes of a conversation on its own page take files, and so does the one that answers from the sources. */
  const attaching = place === "page" || place === "start" || place === "message" || grounded;
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState<string>();
  const [at, setAt] = useState(0);
  const groups = useMentions(naming ? query : undefined);
  const rows = groups.flatMap((group) => group.rows);
  const open = rows.length > 0;
  const chosen = Math.min(at, rows.length - 1);
  const ready = !disabled && !working && !sending;
  /** Why the model cannot be changed now. */
  const fixed = disabled || working ? t`It can be changed when the agent has finished.` : undefined;

  useEffect(() => {
    if (focus !== undefined) box.current?.focus();
  }, [focus]);
  useEffect(() => {
    if (draft === undefined) return;
    setText(draft.text);
    box.current?.focus();
  }, [draft]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-at-${chosen}`)?.scrollIntoView({ block: "nearest" });
  }, [open, chosen, id]);

  const change = (value: string, caret: number) => {
    setText(value);
    setQuery(NAMING.exec(value.slice(0, caret))?.[1]);
    setAt(0);
  };
  const name = (row: MentionRow | undefined) => {
    if (row === undefined) return;
    const caret = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(NAMING, `@${row.name} `);
    setText(before + text.slice(caret));
    setNamed([...named, { name: row.name, kind: row.kind, ref: row.ref }]);
    setQuery(undefined);
    box.current?.focus();
    requestAnimationFrame(() => box.current?.setSelectionRange(before.length, before.length));
  };
  const send = async () => {
    if (!ready || text.trim() === "") return;
    setSending(true);
    const still = named.filter(
      (one, index) =>
        text.includes(`@${one.name}`) &&
        named.findIndex((other) => other.ref === one.ref) === index,
    );
    const taken = await onSend(text, {
      ...(still.length === 0 ? {} : { mentions: still }),
      ...(attached.files.length === 0 ? {} : { files: [...attached.files] }),
    });
    setSending(false);
    if (taken) {
      setText("");
      setNamed([]);
      attached.clear();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (open) {
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step !== 0) setAt((chosen + step + rows.length) % rows.length);
      else if (event.key === "Enter" || event.key === "Tab") name(rows[chosen]);
      else if (event.key === "Escape") setQuery(undefined);
      else return;
      event.preventDefault();
      return;
    }
    if (event.key === "Escape" && onCancel !== undefined) {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    void send();
  };

  const words = label ?? (grounded ? t`Ask your sources` : t`Message the agent`);
  const hint =
    placeholder ??
    (!naming
      ? words
      : place === "start" && !grounded
        ? t`Ask in your own words. Type @ to name a source, a note or a file.`
        : grounded
          ? t`Ask your sources. Type @ to name a source, a note, a claim or a file.`
          : t`Message the agent. Type @ to name a source, a note, a claim or a file.`);
  let index = -1;
  const inner = (
    <>
      <div className="composer-box">
        {open && (
          <div
            className="mention"
            id={`${id}-at`}
            role="listbox"
            aria-label={t`Mention something in the project`}
          >
            {groups.map((group) => (
              // biome-ignore lint/a11y/useSemanticElements: a group of options inside a listbox
              <div key={group.label} role="group" aria-label={group.label}>
                <p className="mention-group" aria-hidden="true">
                  {group.label}
                </p>
                {group.rows.map((row) => {
                  index += 1;
                  const own = index;
                  return (
                    // biome-ignore lint/a11y/useKeyWithClickEvents: the box has the keyboard
                    // biome-ignore lint/a11y/useFocusableInteractive: aria-activedescendant points here
                    <div
                      key={row.ref}
                      className="mention-row"
                      role="option"
                      id={`${id}-at-${own}`}
                      aria-selected={own === chosen}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => name(row)}
                    >
                      <Icon name={row.icon} />
                      <b>{row.name}</b>
                      <span className="meta trunc">{row.meta}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {inside}
        <AttachedList files={attached.files} onRemove={attached.remove} />
        <label className="sr-only" htmlFor={id}>
          {words}
        </label>
        <textarea
          className="textarea"
          id={id}
          ref={box}
          rows={2}
          placeholder={hint}
          value={text}
          disabled={disabled}
          aria-activedescendant={open ? `${id}-at-${chosen}` : undefined}
          aria-describedby={cannot === undefined ? undefined : reasonId}
          onChange={(event) => change(event.target.value, event.target.selectionStart)}
          onBlur={() => setQuery(undefined)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          {attaching && (
            <AttachButton
              attached={attached}
              disabled={
                disabled ? (cannot ?? placeholder ?? t`The agent cannot be asked now.`) : undefined
              }
            />
          )}
          {model !== undefined &&
            (place === "dock" && !grounded ? (
              <>
                <ModelSelect id={`${id}-model`} control={model} disabled={fixed} />
                {thinking && (
                  <ThinkingSelect id={`${id}-thinking`} control={model} disabled={fixed} />
                )}
              </>
            ) : (
              <ModelPick models={model.models} disabled={fixed} onChoose={model.onChoose} />
            ))}
          {onlyMySources !== undefined && (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              aria-pressed={onlyMySources.on}
              title={t`It answers only with what your library and your notes say, and cites each passage`}
              disabled={disabled}
              onClick={() => onlyMySources.turn(!onlyMySources.on)}
            >
              <Icon name="book-open" />
              {t`Only from my sources`}
            </button>
          )}
          {onCancel !== undefined && (
            <button className="btn btn-sm send" type="button" onClick={onCancel}>
              {t`Cancel`}
            </button>
          )}
          <button
            className={`btn btn-sm btn-primary btn-icon${onCancel === undefined ? " send" : ""}`}
            type="button"
            aria-label={t`Send message`}
            title={t`Send (Enter)`}
            disabled={!ready}
            onClick={() => void send()}
          >
            <Icon name="arrow-up" />
          </button>
        </div>
      </div>
      {cannot !== undefined && (
        <p className="composer-hint" id={reasonId} role="status">
          {cannot}
        </p>
      )}
      {cannot === undefined && place === "dock" && about === undefined && !grounded && (
        <p className="composer-hint">{t`Enter to send · Shift+Enter for a new line`}</p>
      )}
    </>
  );
  if (place === "message") return inner;
  if (place === "dock" || place === "plain")
    return (
      <div className="composer">
        {about}
        {inner}
      </div>
    );
  return (
    <div className="s-composer">
      <div className="col">{inner}</div>
    </div>
  );
}

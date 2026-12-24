import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { ModelPick } from "./ModelPick";
import type { Mention } from "./types";
import { type MentionRow, useMentions } from "./useMentions";
import type { ModelChoice, Models } from "./useModels";

/** The model of the next message, and what a change of it does. */
export interface ModelControl {
  readonly models: Models;
  onChoose(choice: ModelChoice): void;
}

/** A dock whose mockup still draws the list of models under its box: it says which one answers. */
function ModelSelect({ id }: { id: string }) {
  const { t } = useLingui();
  const routing = useRequest("routing.get", { scope: "project" });
  const model = routing.data?.rows.find((row) => row.kind === "conversation")?.model.value;
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {t`Model`}
      </label>
      <select
        className="select"
        id={id}
        title={
          model
            ? t`The conversation model is chosen in Settings, Models.`
            : t`No conversation model is chosen in Settings, Models.`
        }
        disabled
      >
        <option>{model ? model.id : t`No model chosen`}</option>
      </select>
    </>
  );
}

/** The "@…" being typed at the caret. */
const NAMING = /@([^@\s]*)$/;

/**
 * The message box. Enter sends and Shift+Enter makes a new line; "@" names something of the project. When it is
 * disabled, the reason is its accessible description: the text of `reasonId`, already on the page.
 */
export function Composer({
  place,
  disabled = false,
  reasonId,
  working = false,
  grounded = false,
  about,
  inside,
  label,
  placeholder,
  model,
  naming = false,
  draft,
  focus,
  onSend,
}: {
  /** Where it is: the Agent page, the page of a new session, or a dock (`plain`: with nothing but Send). */
  place: "page" | "start" | "dock" | "plain";
  disabled?: boolean;
  reasonId?: string;
  /** The agent is busy: sending waits. */
  working?: boolean;
  /** It answers from the person's sources (ADR-0029): the box is "Ask your sources". */
  grounded?: boolean;
  /** What the message is about, over the box, or `inside` it. */
  about?: ReactNode;
  inside?: ReactNode;
  label?: string;
  placeholder?: string;
  model?: ModelControl;
  /** "@" opens the list of what can be named. */
  naming?: boolean;
  /** Words another control puts in the box; a new object each time. */
  draft?: { readonly text: string } | undefined;
  /** Put the caret in the box; a new object asks again. */
  focus?: object | undefined;
  /** Resolves true when the message was taken, so that the box can be emptied. */
  onSend(text: string, mentions: readonly Mention[]): Promise<boolean>;
}) {
  const { t } = useLingui();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [named, setNamed] = useState<readonly Mention[]>([]);
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState<string>();
  const [at, setAt] = useState(0);
  const groups = useMentions(naming ? query : undefined);
  const rows = groups.flatMap((group) => group.rows);
  const open = rows.length > 0;
  const chosen = Math.min(at, rows.length - 1);
  const ready = !disabled && !working && !sending;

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
    const taken = await onSend(text, still);
    setSending(false);
    if (taken) {
      setText("");
      setNamed([]);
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
          aria-describedby={disabled ? reasonId : undefined}
          onChange={(event) => change(event.target.value, event.target.selectionStart)}
          onBlur={() => setQuery(undefined)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          {model !== undefined ? (
            <ModelPick
              models={model.models}
              disabled={
                disabled || working ? t`It can be changed when the agent has finished.` : undefined
              }
              onChoose={model.onChoose}
            />
          ) : (
            place === "dock" && <ModelSelect id={`${id}-model`} />
          )}
          <button
            className="btn btn-sm btn-primary btn-icon send"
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
      {place === "dock" && about === undefined && model === undefined && (
        <p className="composer-hint">{t`Enter to send · Shift+Enter for a new line`}</p>
      )}
    </>
  );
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

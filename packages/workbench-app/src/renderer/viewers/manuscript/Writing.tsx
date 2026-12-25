import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";

/** The name that calls the agent into a conversation. */
export const AGENT = "agent";
const MENTION = /@([\p{L}\p{N}_-]*)$/u;
export const asksAgent = (text: string): boolean =>
  new RegExp(`(^|\\s)@${AGENT}(?![\\p{L}\\p{N}_-])`, "u").test(text);

/**
 * Where something is written on a card of the review: a comment, an answer, what to change of a suggestion. `@` offers the people and
 * the agent when there are any (the agent, when a model was set up); Ctrl+Enter sends, Escape closes the list and then the card.
 */
export function Writing({
  text,
  onText,
  label,
  placeholder,
  names,
  rows,
  missing = false,
  className = "",
  onSend,
  onCancel,
}: {
  text: string;
  onText(text: string): void;
  label: string;
  placeholder: string;
  /** Who can be mentioned; absent where nobody can. */
  names?: readonly string[] | undefined;
  rows: number;
  /** It was sent empty. */
  missing?: boolean;
  className?: string;
  onSend(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const hasModel = useHasModel();
  const area = useRef<HTMLTextAreaElement>(null);
  const [closed, setClosed] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(() => area.current?.focus(), []);
  useEffect(() => {
    if (missing) area.current?.focus();
  }, [missing]);
  const asked = names === undefined || closed ? undefined : MENTION.exec(text)?.[1]?.toLowerCase();
  const found =
    asked === undefined
      ? []
      : [...(hasModel ? [AGENT] : []), ...(names ?? [])].filter((name) =>
          name.toLowerCase().includes(asked),
        );
  const pick = (name: string) => {
    onText(text.replace(MENTION, () => `@${name} `));
    setAt(0);
    area.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const chosen = found[at];
    if (event.key === "Enter" && event.ctrlKey) onSend();
    else if (event.key === "Escape") {
      if (found.length > 0) setClosed(true);
      else onCancel();
    } else if (chosen === undefined) return;
    else if (step !== undefined) setAt((at + step + found.length) % found.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(chosen);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <textarea
        ref={area}
        className={`textarea${className}`}
        {...(className === "" ? {} : { style: { width: "100%", marginTop: "var(--s-2)" } })}
        rows={rows}
        aria-label={label}
        aria-invalid={missing || undefined}
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          setClosed(false);
          setAt(0);
          onText(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {missing && (
        <p className="field-error" role="alert">
          <Icon name="alert" size="sm" />
          <Trans>Write something first.</Trans>
        </p>
      )}
      {found.length > 0 && (
        <div className="ms-mention" role="listbox" aria-label={t`Mention`}>
          {found.map((name, index) => (
            <button
              key={name}
              className="menu-item"
              type="button"
              role="option"
              aria-selected={index === at}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(name)}
            >
              {name === AGENT ? (
                <Icon name="sparkle" className="ico-agent" />
              ) : (
                <Icon name="user" />
              )}
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Icon } from "./Icon";

/** The find bar over a document that is read or written as a page (reader.html #find, files-text.html #markdown-find). */
export function FindBar({
  query,
  status,
  asked,
  onQuery,
  onStep,
  onClose,
}: {
  query: string;
  status: string;
  /** A new object puts the caret in the box again (Ctrl+F while it is open). */
  asked: object;
  onQuery(query: string): void;
  onStep(direction: 1 | -1): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const input = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is the request to put the caret here
  useEffect(() => input.current?.select(), [asked]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onStep(event.shiftKey ? -1 : 1);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=search
    <div className="rd-find" id="find-bar" role="search" aria-label={t`Find in this document`}>
      <div className="field">
        <Icon name="search" />
        <input
          ref={input}
          className="input"
          id="find-text"
          type="search"
          aria-label={t`Find in this document`}
          placeholder={t`Find in this document`}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <span className="meta tnum" id="find-count" role="status">
        {status}
      </span>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Previous match`}
        title={t`Previous (Shift+Enter)`}
        onClick={() => onStep(-1)}
      >
        <Icon name="chevron-left" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Next match`}
        title={t`Next (Enter)`}
        onClick={() => onStep(1)}
      >
        <Icon name="chevron-right" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Close find`}
        title={t`Close (Esc)`}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

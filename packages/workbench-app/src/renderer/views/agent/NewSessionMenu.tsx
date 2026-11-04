import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { kindIcon, type StartableKind } from "./types";

// The mockup's words: "Code session…" announces a repository step that the app does not have yet.
const KINDS: readonly {
  kind: StartableKind;
  words: string;
  grounded?: true;
  icon?: "book-open";
}[] = [
  { kind: "research", words: "Research session" },
  // A research session that answers from the person's sources and cites them (ADR-0029).
  { kind: "research", words: "Grounded research session", grounded: true, icon: "book-open" },
  { kind: "code", words: "Code session…" },
];

/** *New session* starts a research session; its caret opens the menu of kinds (agent.html's split button). */
export function NewSessionMenu({
  onCreate,
}: {
  onCreate(kind: StartableKind, grounded?: boolean): void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const target =
      event.key === "ArrowDown"
        ? items[(index + 1) % items.length]
        : event.key === "ArrowUp"
          ? items[(index - 1 + items.length) % items.length]
          : undefined;
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close();
    }
  };

  return (
    <div className="newsess-wrap">
      <div className="newsess">
        <button
          className="btn btn-primary newsess-main"
          type="button"
          onClick={() => onCreate("research")}
        >
          <Icon name="plus" />
          New session
        </button>
        <button
          ref={button}
          className="btn btn-primary newsess-caret"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label="Choose the kind of session"
          title="Choose the kind of session"
          onClick={() => setOpen(!open)}
        >
          <Icon name="chevron-down" />
        </button>
      </div>
      {open && (
        // The keys are handled on the menu, where they bubble up from the focused item.
        <div
          className="menu"
          id={id}
          role="menu"
          aria-label="New session"
          ref={menu}
          onKeyDown={onKeyDown}
        >
          {KINDS.map(({ kind, words, grounded, icon }) => (
            <button
              key={words}
              className="menu-item"
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                onCreate(kind, grounded === true);
              }}
            >
              <Icon name={icon ?? kindIcon(kind)} />
              {words}
            </button>
          ))}
          <hr className="menu-sep" />
          <p className="menu-note">
            A code session starts by choosing the code subject's repository.
          </p>
          <p className="menu-note">
            Choosing the repository: not yet available. A code session is not bound to one.
          </p>
        </div>
      )}
    </div>
  );
}

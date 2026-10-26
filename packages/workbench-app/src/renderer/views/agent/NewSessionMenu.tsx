import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { KIND_WORDS, kindIcon, type StartableKind } from "./types";

const KINDS: readonly StartableKind[] = ["research", "code"];

/** *New session* asks for the kind: a button that opens a small menu. */
export function NewSessionMenu({ onCreate }: { onCreate(kind: StartableKind): void }) {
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
          ref={button}
          className="btn btn-primary newsess-main"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          <Icon name="plus" />
          New session
        </button>
      </div>
      {open && (
        // The keys are handled on the menu, where they bubble up from the focused item.
        <div
          className="menu"
          id={id}
          role="menu"
          aria-label="Kind of session"
          ref={menu}
          onKeyDown={onKeyDown}
        >
          {KINDS.map((kind) => (
            <button
              key={kind}
              className="menu-item"
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                onCreate(kind);
              }}
            >
              <Icon name={kindIcon(kind)} />
              {KIND_WORDS[kind].one}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

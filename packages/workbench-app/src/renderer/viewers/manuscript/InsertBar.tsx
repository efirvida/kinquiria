import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { InsertKind } from "./InsertDialog";
import { INSERT_KINDS } from "./insertKinds";

const KEY = "gs-insert-bar";

/** Whether the bar is shown, remembered on this computer. */
export function useInsertBar(): readonly [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== "hidden";
    } catch {
      return true;
    }
  });
  return [
    shown,
    (next) => {
      setShown(next);
      try {
        localStorage.setItem(KEY, next ? "shown" : "hidden");
      } catch {
        // Storage blocked: it is hidden until the file is closed.
      }
    },
  ];
}

/** What only this application puts into a text, over the text: each button opens the window of Insert. One stop of Tab; the arrows move in it. */
export function InsertBar({ onInsert }: { onInsert(kind: InsertKind): void }) {
  const { t, i18n } = useLingui();
  const bar = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const last = INSERT_KINDS.length - 1;
  return (
    <div
      className="ms-bar"
      role="toolbar"
      aria-label={t`Insert from the project`}
      ref={bar}
      onKeyDown={(event) => {
        const to = {
          ArrowRight: at === last ? 0 : at + 1,
          ArrowLeft: at === 0 ? last : at - 1,
          Home: 0,
          End: last,
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        setAt(to);
        bar.current?.querySelectorAll("button")[to]?.focus();
      }}
    >
      {INSERT_KINDS.map(({ kind, icon, name, tip }, index) => (
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          key={kind}
          title={i18n._(tip)}
          tabIndex={index === at ? 0 : -1}
          onClick={() => {
            setAt(index);
            onInsert(kind);
          }}
        >
          <Icon name={icon} />
          <span>{i18n._(name)}</span>
        </button>
      ))}
    </div>
  );
}

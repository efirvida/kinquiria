import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { changeAppearance, getAppearance, subscribeAppearance } from "../appearance/appearance";
import { THEME_MODES, type ThemeMode } from "../theme";
import { Icon, type IconName } from "./Icon";

const LABEL: Record<ThemeMode, MessageDescriptor> = {
  system: msg`System`,
  light: msg`Light`,
  dark: msg`Dark`,
};
const ICON: Record<ThemeMode, IconName> = { system: "monitor", light: "sun", dark: "moon" };

/** The title bar's theme menu: three radio items, remembered across loads. */
export function ThemeMenu() {
  const { t, i18n } = useLingui();
  // The same choice as Settings > Appearance: one setting, kept by the appearance store (ADR-0065).
  const mode = useSyncExternalStore(subscribeAppearance, () => getAppearance().theme);
  const [open, setOpen] = useState(false);
  const label = t`Theme: ${i18n._(LABEL[mode])}`;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const away = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const choose = (next: ThemeMode) => {
    changeAppearance({ theme: next });
    setOpen(false);
    button.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      button.current?.focus();
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const items = [
      ...(root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + step + items.length) % items.length]?.focus();
  };

  return (
    <div className="theme-select" ref={root}>
      <button
        ref={button}
        className="btn btn-ghost btn-icon"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
      >
        <Icon name={ICON[mode]} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={t`Theme`} onKeyDown={onKeyDown}>
          {THEME_MODES.map((item) => (
            <button
              key={item}
              className="menu-item"
              type="button"
              role="menuitemradio"
              aria-checked={item === mode}
              tabIndex={item === mode ? 0 : -1}
              onClick={() => choose(item)}
            >
              <Icon name={ICON[item]} />
              {i18n._(LABEL[item])}
              <Icon name="check" className="check" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

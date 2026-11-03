import {
  ANNOTATION_COLORS,
  type AnnotationColor,
  DEFAULT_ANNOTATION_COLOR,
} from "@kinquiria/library/annotations";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";

/** The five colours of a person's highlight (reader.html, ADR-0056 decision 15), named as people say them. */
export const COLOUR_NAME: Record<AnnotationColor, string> = {
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  pink: "Pink",
  orange: "Orange",
};

const swatchStyle = (color: AnnotationColor) =>
  ({ "--sw": `var(--hl-${color})`, "--sw-rule": `var(--hl-${color}-rule)` }) as CSSProperties;

/** The colour a highlight has: its own, or the default when it never had one. */
export const colourOf = (color: AnnotationColor | undefined): AnnotationColor =>
  color ?? DEFAULT_ANNOTATION_COLOR;

/** A small round swatch with the colour's name, for a note's row. */
export function ColourDot({ color }: { color: AnnotationColor }) {
  return (
    <span
      className="rd-dot"
      role="img"
      aria-label={COLOUR_NAME[color]}
      title={COLOUR_NAME[color]}
      style={swatchStyle(color)}
    />
  );
}

/** The five swatches; the chosen one carries a check, so colour is never the only sign. */
export function Swatches({
  value,
  label,
  menu,
  onChange,
}: {
  value: AnnotationColor;
  label: string;
  /** In a menu (the toolbar's) the swatches are menu items; elsewhere they are a radio group. */
  menu: boolean;
  onChange(color: AnnotationColor): void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next =
      ANNOTATION_COLORS[
        (ANNOTATION_COLORS.indexOf(value) + step + ANNOTATION_COLORS.length) %
          ANNOTATION_COLORS.length
      ];
    if (next === undefined) return;
    onChange(next);
    requestAnimationFrame(() =>
      group.current?.querySelector<HTMLElement>(`[data-color="${next}"]`)?.focus(),
    );
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the group as a role=radiogroup / menu of buttons
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is a radiogroup or a menu, both of which take a label
    // biome-ignore lint/a11y/noStaticElementInteractions: the group handles the arrow keys of its roving tabindex
    <div
      className="rd-swatches"
      role={menu ? "menu" : "radiogroup"}
      aria-label={label}
      ref={group}
      onKeyDown={onKeyDown}
    >
      {ANNOTATION_COLORS.map((color) => (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is radio or menuitemradio, both of which take aria-checked
        <button
          key={color}
          className="rd-swatch"
          type="button"
          role={menu ? "menuitemradio" : "radio"}
          aria-checked={color === value}
          aria-label={COLOUR_NAME[color]}
          title={COLOUR_NAME[color]}
          data-color={color}
          tabIndex={color === value ? 0 : -1}
          style={swatchStyle(color)}
          onClick={() => onChange(color)}
        >
          <Icon name="check" size="sm" />
        </button>
      ))}
    </div>
  );
}

/** The toolbar's colour control: a swatch button that opens the five; the one chosen is what new highlights get. */
export function ColourControl({
  color,
  onColor,
}: {
  color: AnnotationColor;
  onColor(color: AnnotationColor): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const away = (event: MouseEvent) => {
      if (
        root.current !== null &&
        event.target instanceof Node &&
        !root.current.contains(event.target)
      )
        setOpen(false);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, [open]);
  const name = `Highlight colour: ${COLOUR_NAME[color]}`;
  return (
    <div className="menu-anchor rd-colour" ref={root}>
      <button
        ref={button}
        className="btn btn-ghost btn-sm rd-colour-btn"
        type="button"
        id="hl-colour"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="hl-colour-menu"
        aria-label={name}
        title={name}
        onClick={() => setOpen((now) => !now)}
      >
        <span className="rd-dot" aria-hidden="true" style={swatchStyle(color)} />
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="rd-swatch-pop" id="hl-colour-menu">
          <Swatches
            value={color}
            label="Highlight colour"
            menu
            onChange={(next) => {
              onColor(next);
              setOpen(false);
              button.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}

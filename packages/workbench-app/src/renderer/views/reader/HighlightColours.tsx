import {
  ANNOTATION_COLORS,
  type AnnotationColor,
  DEFAULT_ANNOTATION_COLOR,
} from "@kinquiria/library/annotations";
import { useLingui } from "@lingui/react/macro";
import { type CSSProperties, type KeyboardEvent, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";

/** The five colours of a person's highlight (reader.html, ADR-0056 decision 15), named as people say them. */
export function useColourNames(): Record<AnnotationColor, string> {
  const { t } = useLingui();
  return {
    yellow: t`Yellow`,
    green: t`Green`,
    blue: t`Blue`,
    pink: t`Pink`,
    orange: t`Orange`,
  };
}

const swatchStyle = (color: AnnotationColor) =>
  ({ "--sw": `var(--hl-${color})`, "--sw-rule": `var(--hl-${color}-rule)` }) as CSSProperties;

/** The colour a highlight has: its own, or the default when it never had one. */
export const colourOf = (color: AnnotationColor | undefined): AnnotationColor =>
  color ?? DEFAULT_ANNOTATION_COLOR;

/** A small round swatch with the colour's name, for a note's row. */
export function ColourDot({ color }: { color: AnnotationColor }) {
  const names = useColourNames();
  return (
    <span
      className="rd-dot"
      role="img"
      aria-label={names[color]}
      title={names[color]}
      style={swatchStyle(color)}
    />
  );
}

/** The five swatches; the chosen one carries a check, so colour is never the only sign. */
export function Swatches({
  value,
  label,
  onChange,
}: {
  value: AnnotationColor;
  label: string;
  onChange(color: AnnotationColor): void;
}) {
  const names = useColourNames();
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
    <div
      className="rd-swatches"
      role="radiogroup"
      aria-label={label}
      ref={group}
      onKeyDown={onKeyDown}
    >
      {ANNOTATION_COLORS.map((color) => (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws the swatches as buttons with role=radio
        <button
          key={color}
          className="rd-swatch"
          type="button"
          role="radio"
          aria-checked={color === value}
          aria-label={names[color]}
          title={names[color]}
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

/** The five colours as the rows of a menu; the one in use has the tick. */
export const colourRows = (
  names: Record<AnnotationColor, string>,
  value: AnnotationColor,
  onChange: (color: AnnotationColor) => void,
): readonly MenuRow[] =>
  ANNOTATION_COLORS.map((color) => ({
    label: names[color],
    dot: color,
    radio: true,
    checked: color === value,
    run: () => onChange(color),
  }));

/** The toolbar's colour control, shown while a tool that marks is on: what new highlights get. */
export function ColourControl({
  color,
  onColor,
}: {
  color: AnnotationColor;
  onColor(color: AnnotationColor): void;
}) {
  const { t } = useLingui();
  const names = useColourNames();
  const name = t`Highlight colour: ${names[color]}`;
  return (
    <MenuButton
      align="start"
      id="hl-colour"
      className="btn btn-ghost btn-sm rd-colour-btn"
      label={name}
      name={name}
      title={name}
      rows={() => colourRows(names, color, onColor)}
    >
      <span className="rd-dot" aria-hidden="true" style={swatchStyle(color)} />
      <Icon name="chevron-down" size="sm" />
    </MenuButton>
  );
}

import type { KeyboardEvent, ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import type { MenuPoint } from "../../ui/Menu";

export const Failure = ({ text }: { text: string }) => (
  <p className="rv-check is-warn" role="alert">
    <Icon name="alert" />
    <span>{text}</span>
  </p>
);

/** What the list does with any of its cards. */
export interface CardActs {
  select(id: string): void;
  menu(id: string, at: MenuPoint, opener: HTMLElement): void;
  /** Moves the focus to the card before or after. */
  move(from: HTMLElement, step: 1 | -1): void;
}

/** One card of the review: chosen with a press or with Enter, the arrows go from one to the next. */
export function Card({
  id,
  className,
  label,
  current,
  acts,
  onKey,
  children,
}: {
  id: string;
  className: string;
  label: string;
  current: boolean;
  acts: CardActs;
  /** A key of this kind of card; answering `true` takes it. */
  onKey?(event: KeyboardEvent): boolean;
  children: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (onKey?.(event)) return event.preventDefault();
    if (event.key === "Enter") acts.select(id);
    else if (event.key === "ArrowDown") acts.move(event.currentTarget, 1);
    else if (event.key === "ArrowUp") acts.move(event.currentTarget, -1);
    else return;
    event.preventDefault();
  };
  return (
    <article
      data-id={id}
      className={current ? `${className} is-current` : className}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a card is chosen with the keyboard, as the mockup draws it.
      tabIndex={0}
      aria-current={current || undefined}
      aria-label={label}
      onClick={() => acts.select(id)}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
        acts.select(id);
        acts.menu(id, { x: event.clientX, y: event.clientY }, event.currentTarget);
      }}
    >
      {children}
    </article>
  );
}

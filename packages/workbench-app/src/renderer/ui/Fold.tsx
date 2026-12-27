import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/**
 * A section that opens and closes under its title: a part of the side panel (`panel-section is-folded`) or of the dock
 * (`ref-fold`). What it holds is said beside the title, so nothing has to be opened to know there is something. It is drawn when
 * it opens for the first time, and stays: a list of thousands costs nothing while it is closed.
 */
export function Fold({
  label,
  end,
  opened = false,
  className = "ref-fold",
  summaryClass,
  id,
  onToggle,
  children,
}: {
  label: ReactNode;
  /** After the title: a count, or a chip for what waits for a person. */
  end?: ReactNode;
  /** The section opens by itself when this becomes true; the person can still close it. */
  opened?: boolean;
  className?: string;
  summaryClass?: string;
  id?: string;
  /** The person, or the place, opened or closed it. */
  onToggle?(open: boolean): void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(opened);
  useEffect(() => {
    if (opened) setOpen(true);
  }, [opened]);
  const drawn = useRef(false);
  drawn.current ||= open || opened;
  return (
    <details
      className={className}
      id={id}
      open={open}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        onToggle?.(event.currentTarget.open);
      }}
    >
      <summary className={summaryClass}>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <span className="label">{label}</span>
        {end}
      </summary>
      {drawn.current && children}
    </details>
  );
}

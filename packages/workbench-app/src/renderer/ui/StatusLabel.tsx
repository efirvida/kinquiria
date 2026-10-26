import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type Tone = "on" | "off" | "warn" | "error" | "agent";

/** A state in words with an icon; colour only reinforces it. */
export function StatusLabel({
  tone,
  icon,
  children,
}: {
  tone: Tone;
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <span className={`st st-sm is-${tone}`}>
      <Icon name={icon} />
      {children}
    </span>
  );
}

export const NotYetAvailable = () => (
  <StatusLabel tone="off" icon="clock">
    Not yet available
  </StatusLabel>
);

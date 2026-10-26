import type { ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * The honest state of an element whose server method does not exist yet: the control is drawn as
 * the mockup draws it, disabled, with the reason as its title. It is never omitted and never
 * pretends to work (docs/design/mockups are the specification; the audit's RC6).
 */
export const unavailable = (what: string) =>
  ({ "aria-disabled": true, title: `${what}: not yet available` }) as const;

/** A whole region that has no data source yet, in words, with the reason underneath. */
export function Unavailable({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="unavailable" role="note">
      <p className="unavailable-title">
        <Icon name="clock" />
        {title}: not yet available
      </p>
      {children !== undefined && <p className="unavailable-reason">{children}</p>}
    </div>
  );
}

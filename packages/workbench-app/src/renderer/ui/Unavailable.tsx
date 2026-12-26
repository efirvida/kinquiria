import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** A whole region that has no data source yet, in words, with the reason underneath. */
export function Unavailable({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="unavailable">
      <p className="unavailable-title">
        <Icon name="clock" />
        <Trans>{title}: not yet available</Trans>
      </p>
      {children !== undefined && <p className="unavailable-reason">{children}</p>}
    </div>
  );
}

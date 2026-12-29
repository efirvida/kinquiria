import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** Why something could not be done, said where the person asked for it. */
export function Failure({ children }: { children: ReactNode }) {
  return (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {children}
    </p>
  );
}

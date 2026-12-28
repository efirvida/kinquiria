import { createContext } from "react";
import type { OpenDialog } from "./types";

/** The suggested scripts the agent asks to add and run now, here or on another computer: that question shows them, so their own card waits. */
export const AskedFiles = createContext<ReadonlySet<string>>(new Set());

export const askedFiles = (dialogs: readonly OpenDialog[]): ReadonlySet<string> =>
  new Set(
    dialogs.flatMap(({ request }) =>
      request.kind !== "confirm"
        ? []
        : request.remember?.script?.fresh === true
          ? [request.remember.notebook]
          : request.permission?.kind === "job" && request.permission.fresh === true
            ? [request.permission.path]
            : [],
    ),
  );

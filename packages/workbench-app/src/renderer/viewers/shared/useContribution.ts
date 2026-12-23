import { useEffect, useRef } from "react";
import type { HostApi, LiveContributions } from "../types";

/**
 * Puts what a viewer adds into the host's slots, and again when `key` (all that is drawn of it, as text) changes. What a
 * menu or a button does is read when it is used, so a new function alone puts nothing again.
 */
export function useContribution(host: HostApi, live: LiveContributions, key: string): void {
  const latest = useRef(live);
  latest.current = live;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the content of `live`.
  useEffect(() => {
    const { modes, menu, kind, ...rest } = latest.current;
    return host.contribute({
      ...rest,
      ...(modes && { modes: { ...modes, select: (id) => latest.current.modes?.select(id) } }),
      ...(menu && {
        menu: { name: menu.name, rows: (own) => latest.current.menu?.rows(own) ?? [] },
      }),
      ...(kind && {
        kind: {
          ...kind,
          ...(kind.rows && { rows: () => latest.current.kind?.rows?.() ?? [] }),
        },
      }),
    });
  }, [host, key]);
}

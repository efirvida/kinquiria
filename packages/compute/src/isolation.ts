/**
 * Isolation posture recorded per Run (ADR-0042). A posture that is not `enforced`
 * with at least one real layer fails the Run; it is never degraded silently.
 */
export type IsolationLayer = "bwrap" | "seatbelt" | "winsbx" | "none";

export interface IsolationPosture {
  readonly layers: readonly IsolationLayer[];
  readonly status: "enforced" | "unavailable";
  /** Helper name -> `sha256:<hex>`. */
  readonly assets?: Readonly<Record<string, string>>;
}

export function isolationRefusal(posture: IsolationPosture | undefined): string | undefined {
  if (!posture) return "isolation posture was not reported";
  if (posture.status !== "enforced") return "isolation is unavailable";
  if (posture.layers.length === 0 || posture.layers.every((layer) => layer === "none"))
    return "no isolation layer was applied";
  return undefined;
}

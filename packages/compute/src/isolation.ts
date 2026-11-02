/**
 * Isolation posture recorded per Run (ADR-0042, amended 2026-11-02).
 *
 * - `enforced`: an OS isolation layer is in force; it must name a real layer.
 * - `environment-only`: the command runs inside a conda environment and no OS
 *   layer is applied. It is stated as a fact, never as a sandbox: its grants
 *   are declarations the process is not held to.
 * - `unavailable`: no posture; the Run fails and is never degraded silently.
 */
export type IsolationLayer = "bwrap" | "seatbelt" | "winsbx" | "none";

export interface IsolationPosture {
  readonly layers: readonly IsolationLayer[];
  readonly status: "enforced" | "environment-only" | "unavailable";
  /** Helper name -> `sha256:<hex>`. */
  readonly assets?: Readonly<Record<string, string>>;
}

export function isolationRefusal(posture: IsolationPosture | undefined): string | undefined {
  if (!posture) return "isolation posture was not reported";
  if (posture.status === "unavailable") return "isolation is unavailable";
  const realLayers = posture.layers.filter((layer) => layer !== "none");
  if (posture.status === "environment-only") {
    if (realLayers.length > 0)
      return "an environment-only posture cannot name an OS isolation layer";
    return undefined;
  }
  if (posture.layers.length === 0 || realLayers.length === 0)
    return "no isolation layer was applied";
  return undefined;
}

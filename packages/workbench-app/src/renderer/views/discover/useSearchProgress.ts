import { useEvent } from "../../bridge/bridge";

/**
 * Calls `onProgress` each time one of the agent's search tools finishes, so the results, the run
 * details and the counters grow while the agent works instead of appearing when it stops. A run is
 * written by `discover_run` and its judgments by `discover_judge`; both are tools whose names start
 * with `discover_` (the conversation shows a judge tool under another word, but the prefix holds).
 */
export function useSearchProgress(onProgress: () => void): void {
  useEvent("agent.item", ({ item }) => {
    if (item.kind === "tool" && item.tool.startsWith("discover_") && item.state !== "running")
      onProgress();
  });
}

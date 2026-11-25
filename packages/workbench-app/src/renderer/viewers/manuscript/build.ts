import { useCallback, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import type { HostApi } from "../types";

export type Build =
  | { state: "idle" }
  | { state: "building" }
  | { state: "unavailable"; reason: string }
  | { state: "failed"; message: string };

/** Asks the server to build the open file. This build ships no TeX toolchain (ADR-0013 decision 20), and the answer says so. */
export function useBuild(host: HostApi, path: string): { build: Build; run(): void } {
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const run = useCallback(() => {
    setBuild({ state: "building" });
    host.request("manuscript.build", { path }).then(
      (result) => setBuild({ state: "unavailable", reason: result.reason }),
      (error: unknown) => setBuild({ state: "failed", message: messageOf(error) }),
    );
  }, [host, path]);
  return { build, run };
}

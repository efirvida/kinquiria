import { useState } from "react";
import { messageOf, useBridge } from "../bridge/bridge";

/** Which LaTeX builds when the computer has one and the application keeps Tectonic: the person says (ADR-0090). */
export function useLatexChoice(changed: () => void): {
  use(which: "own" | "application"): void;
  readonly problem: string | undefined;
} {
  const bridge = useBridge();
  const [problem, setProblem] = useState<string>();
  return {
    use: (value) => {
      setProblem(undefined);
      bridge
        .request("settings.set", { scope: "user", key: "manuscript.latex", value })
        .then(changed, (error: unknown) => setProblem(messageOf(error)));
    },
    problem,
  };
}

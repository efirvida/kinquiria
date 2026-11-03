import { useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { type AskOutcome, askVariants } from "./ask-variants";

/**
 * "Ask the agent" for a keyword or preferred term: starts the task and keeps its outcome for that subject only, so the
 * outcome of one keyword is not shown on the next (the dock of the keyword map).
 */
export function useAskVariants(libraryId: string | null) {
  const bridge = useBridge();
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<{ id: string; outcome: AskOutcome }>();
  return {
    asking,
    outcomeOf: (id: string): AskOutcome | undefined =>
      asked?.id === id ? asked.outcome : undefined,
    ask(id: string, normalForm: string) {
      setAsking(true);
      void askVariants((method, params) => bridge.request(method, params), normalForm, libraryId)
        .then((outcome) => setAsked({ id, outcome }))
        .finally(() => setAsking(false));
    },
  };
}

import { type ReactNode, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

type Outcome = {
  status: "attached" | "not_found" | "offline" | "budget_exhausted" | "rejected";
  textStatus: string;
  attempts: readonly { source: string; outcome: string; detail?: string }[];
  problems: readonly string[];
};

const SOURCES: Record<string, string> = {
  metadata: "The publisher's link",
  unpaywall: "Unpaywall",
  europepmc: "Europe PMC",
  elsevier: "Elsevier open access",
  springernature: "Springer Nature open access",
  "landing-page": "The article page",
  core: "CORE",
  arxiv: "arXiv",
};
const sourceName = (id: string) => SOURCES[id] ?? id;

/** What came of it, in words a person can act on. */
function outcomeLines(result: Outcome): string[] {
  switch (result.status) {
    case "attached":
      return [
        result.textStatus === "extracted"
          ? "Attached. Its text was read, so the reference is searchable in full text."
          : "Attached. No text could be read from it (a scan would need OCR).",
      ];
    case "offline":
      return ["Offline: no network grant. Nothing was asked."];
    case "budget_exhausted":
      return ["Stopped: the request budget ran out before an open copy was found."];
    case "rejected":
      return ["The library did not accept this source."];
    default: {
      const refused = result.attempts.filter((a) => /403|401/.test(a.detail ?? "")).length;
      return [
        `No open copy found. ${result.attempts.length} places were tried${refused > 0 ? `, ${refused} refused the request` : ""}.`,
      ];
    }
  }
}

/**
 * Asks the open-access locations (never a paywall) for the full text of a reference that has none,
 * and says what each place answered. The server records every attempt in the library.
 */
export function FullTextAction({
  libraryId,
  sourceId,
  more,
}: {
  libraryId: string;
  sourceId: string;
  /** The block's other actions, on the next line of the same row (library.html, #no-fulltext). */
  more?: ReactNode;
}) {
  const bridge = useBridge();
  const [state, setState] = useState<
    | { state: "idle" }
    | { state: "running" }
    | { state: "done"; result: Outcome }
    | { state: "failed"; error: string }
  >({ state: "idle" });
  const get = async () => {
    setState({ state: "running" });
    try {
      setState({
        state: "done",
        result: await bridge.request("library.fullText", { libraryId, sourceId }),
      });
    } catch (failure) {
      setState({ state: "failed", error: messageOf(failure) });
    }
  };
  return (
    <>
      <div className="ref-block-actions">
        <button
          className="btn btn-primary"
          type="button"
          aria-busy={state.state === "running"}
          disabled={state.state === "running"}
          title="Looks only in open-access locations: it never goes around a paywall"
          onClick={() => void get()}
        >
          <Icon name="download" />
          {state.state === "running" ? "Looking in open locations…" : "Get open full text"}
        </button>
        <span className="meta">Open-access copies only</span>
        {more !== undefined && (
          <>
            <span className="row-break" />
            {more}
          </>
        )}
      </div>
      {state.state === "failed" && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {state.error}
        </p>
      )}
      {state.state === "done" && (
        <div className="ft-result" role="status">
          {outcomeLines(state.result).map((line) => (
            <p className="meta" key={line}>
              {line}
            </p>
          ))}
          {state.result.status === "not_found" && (
            <details>
              <summary>What each place answered</summary>
              <ul>
                {state.result.attempts.map((attempt) => (
                  <li key={`${attempt.source}-${attempt.outcome}-${attempt.detail ?? ""}`}>
                    {sourceName(attempt.source)}: {attempt.outcome.replaceAll("_", " ")}
                    {attempt.detail ? ` (${attempt.detail})` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}

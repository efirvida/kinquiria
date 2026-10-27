import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

/** Shared choices only: organising or merging labels belongs to Vocabulary. */
export function KeywordPicker({
  labels,
  libraryId,
  sourceId,
  workKey,
  discover = false,
}: {
  labels: readonly string[];
  libraryId?: string;
  sourceId?: string;
  workKey?: string;
  discover?: boolean;
}) {
  const bridge = useBridge();
  const recognition = useRequest("keywords.recognise", labels.length ? { labels } : null);
  const [pressed, setPressed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const identity = JSON.stringify([labels, libraryId, sourceId, workKey]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity represents the complete work and labels
  useEffect(() => {
    setPressed([]);
    setError(undefined);
  }, [identity]);
  useEvent("keywords.changed", recognition.reload);
  const known = new Map(recognition.data?.recognised.map((entry) => [entry.label, entry]));
  const chosen = pressed.filter((label) => !known.has(label));
  const enabled = libraryId !== undefined;
  const note =
    error ??
    recognition.error ??
    (labels.length === 0
      ? "The providers gave no keywords for this work."
      : !enabled
        ? "Import the work to choose its keywords for the project."
        : "Choose the ones that matter to this project. Studying, merging and organising them comes later in Vocabulary.");
  const add = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await bridge.request("keywords.project.add", {
        labels: chosen.map((label) => ({
          label,
          ...(libraryId === undefined ? {} : { libraryId }),
          ...(sourceId === undefined ? {} : { sourceId }),
          ...(workKey === undefined ? {} : { workKey }),
        })),
      });
      recognition.reload();
      setPressed([]);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ul
        className="keywords kw-pick"
        id="kw-list"
        aria-label={discover ? "Keywords of this work" : "Keywords"}
      >
        {[...new Set(labels)].map((label) => {
          const match = known.get(label);
          return (
            <li key={label}>
              {match ? (
                <span
                  className="chip chip-selected"
                  title={
                    match.by === "concept"
                      ? `A concept of the vocabulary: ${match.concept}`
                      : "In the project’s keywords"
                  }
                >
                  <Icon name="check" />
                  {label}
                </span>
              ) : (
                <button
                  className="chip"
                  type="button"
                  aria-pressed={chosen.includes(label)}
                  disabled={!enabled || busy}
                  title={enabled ? "Choose for the project’s keywords" : undefined}
                  onClick={() =>
                    setPressed((current) =>
                      current.includes(label)
                        ? current.filter((item) => item !== label)
                        : [...current, label],
                    )
                  }
                >
                  <Icon name="plus" />
                  {label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="kw-foot">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="kw-add"
          disabled={!enabled || chosen.length === 0 || busy}
          onClick={() => void add()}
        >
          {chosen.length ? `Add ${chosen.length} to project keywords` : "Add to project keywords"}
        </button>
        <span className="meta" id="kw-note">
          {note}
        </span>
      </div>
    </>
  );
}

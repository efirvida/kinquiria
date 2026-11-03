import { useEffect, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { kindLabel, type ProjectWorkQuery } from "./bibliometrics";

/** Native dialog owns focus trapping (Escape is blocked, the corner button closes) and returning focus to the ranking link. */
export function BibliometricsWorks({
  title,
  query,
  onOpenReference,
  onClose,
}: {
  title: string;
  query: ProjectWorkQuery;
  onOpenReference(qualifiedRef: string): void;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [offset, setOffset] = useState(0);
  const [previous, setPrevious] = useState<number[]>([]);
  const page = useRequest("project.bibliometrics.works", { ...query, offset, limit: 100 });
  // useRequest retains the preceding answer while loading: never label it as the new page.
  const data = page.data?.offset === offset ? page.data : undefined;
  const rows = data?.rows ?? [];
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      id="work-dialog"
      ref={dialog}
      aria-labelledby="work-dialog-title"
      onClose={onClose}
      onCancel={(e) => e.preventDefault()}
    >
      <div className="analysis-head">
        <h2 id="work-dialog-title">{title}</h2>
        <form method="dialog">
          <button
            className="btn btn-ghost btn-icon btn-sm dialog-close"
            type="submit"
            // biome-ignore lint/a11y/noAutofocus: focus moves into the dialog when it opens
            autoFocus
            aria-label="Close"
            title="Close"
          >
            <Icon name="x" />
          </button>
        </form>
      </div>
      <p className="meta" role="status">
        {page.loading
          ? "Loading works…"
          : page.error
            ? page.error
            : `${data?.total ?? 0} selected works · ${data?.libraries.length ?? 0} contributing libraries`}
      </p>
      {data?.selectionStatus === "incomplete" && (
        <p className="notice is-warn" role="status">
          Partial project results. Omitted libraries:{" "}
          {data.omittedLibraries.map((item) => `${item.libraryId} (${item.reason})`).join("; ")}.
          Project totals are incomplete.
        </p>
      )}
      <ul id="work-dialog-body">
        {rows.map((row) => (
          <li key={row.qualifiedRef}>
            <button
              className="rank-link"
              type="button"
              onClick={() => {
                onClose();
                onOpenReference(row.qualifiedRef);
              }}
            >
              {row.title}
            </button>
            <p>
              {row.libraryId} · {row.qualifiedRef} · {row.year ?? "No year"} ·{" "}
              {kindLabel(row.workKind)} · {row.venues.join("; ") || "No venue"}
            </p>
            <p>
              {row.authorships} version-level authorships · {row.versions} version(s) ·{" "}
              {row.references} stored references
            </p>
            {row.duplicateSources.length > 0 && (
              <p>
                Also recorded in {row.duplicateSources.map((source) => source.libraryId).join(", ")}
                ; the first project-library record supplies analyzed metadata.
              </p>
            )}
            {row.citation && (
              <p>
                {row.citation.count} citations · {row.citation.provider} · {row.citation.asOf}
              </p>
            )}
          </li>
        ))}
      </ul>
      {!page.loading && !page.error && data?.nextOffset === null && !rows.length && (
        <p className="meta">No data in this selection.</p>
      )}
      <div className="analysis-actions">
        <button
          className="btn btn-sm"
          type="button"
          disabled={page.loading || !previous.length}
          onClick={() => {
            setOffset(previous.at(-1) ?? 0);
            setPrevious((stack) => stack.slice(0, -1));
          }}
        >
          Previous page
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={page.loading || !data || data.nextOffset === null}
          onClick={() => {
            if (data?.nextOffset !== null && data?.nextOffset !== undefined) {
              setPrevious((stack) => [...stack, offset]);
              setOffset(data.nextOffset);
            }
          }}
        >
          Next page
        </button>
      </div>
    </dialog>
  );
}

import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { StatusLabel } from "../../ui/StatusLabel";
import { TaskRun, useBackgroundPass } from "./TaskRun";
import type { EnrichmentTask, SourceDetail } from "./types";

/** `2026-12-18T10:00:00Z` as the day the mockups write dates: `2026-12-18`. */
const day = (timestamp: string) => timestamp.slice(0, 10);

/**
 * The reference's Enrichment block (docs/design/mockups/library-enrichment.html, an agent draft): whether a
 * database has been asked about it, from which one and on what day, the fields it filled, or why the last attempt
 * failed. Until an enrichment has run, what the reference lacks is unknown, not absent (ADR-0010).
 */
export function EnrichmentBlock({ detail }: { detail: SourceDetail }) {
  const bridge = useBridge();
  const state = detail.metadata.enrichment;
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const enrich = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      await bridge.request("library.enrich", {
        libraryId: detail.libraryId,
        sourceId: detail.sourceId,
      });
    } catch (failure) {
      // The request itself was refused (no network grant, a read-only library): nothing was asked, nothing recorded.
      setRefused(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="ref-sec" aria-labelledby="enr-label">
      <div className="ref-block">
        <div className="ref-block-head">
          <h3 className="name" id="enr-label">
            Enrichment
          </h3>
          <span className="ft-chips">
            {state.status === "enriched" ? (
              <StatusLabel tone="on" icon="check-circle">
                Enriched
              </StatusLabel>
            ) : (
              <StatusLabel
                tone={state.reason === undefined ? "off" : "error"}
                icon={state.reason === undefined ? "minus-circle" : "x-circle"}
              >
                Not enriched
              </StatusLabel>
            )}
          </span>
        </div>
        <div className="ref-block-meta">
          {refused !== undefined ? (
            <span role="alert">{refused}</span>
          ) : state.status === "enriched" ? (
            <>
              <span>
                From {state.provider} on {day(state.at ?? "")}
              </span>
              <span>
                Filled:{" "}
                {(state.fields ?? []).length === 0
                  ? "nothing, the reference already stated what the database held"
                  : (state.fields ?? []).join(", ")}
              </span>
            </>
          ) : state.reason === undefined ? (
            <span>
              No database has been asked about this reference. A missing abstract, venue or
              identifier here is unknown, not absent.
            </span>
          ) : (
            <span>
              The attempt of {day(state.triedAt ?? "")} failed: {state.reason}. Nothing was filled.
            </span>
          )}
        </div>
        <div className="ref-block-actions">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-busy={busy}
            disabled={busy}
            onClick={() => void enrich()}
          >
            <Icon name="refresh" />
            Enrich this reference
          </button>
        </div>
      </div>
    </section>
  );
}

/** Enrich references (docs/design/mockups/library-enrichment.html, #enrich-library): progress and counts of the pass. */
export function EnrichmentDialog({
  title,
  precount,
  task,
  onCancel,
  onClose,
}: {
  title: string;
  precount: { notEnriched: number; lookable: number; skipped: number } | undefined;
  task: EnrichmentTask | undefined;
  onCancel(): void;
  onClose(): void;
}) {
  const progress = task?.progress;
  const finished = task !== undefined && !["queued", "running"].includes(task.state);
  const counts = progress?.counts ?? { enriched: 0, nothing_to_add: 0, not_found: 0, failed: 0 };
  return (
    <Modal
      title={`Enrich references in ${title}`}
      className="fta"
      header={{
        icon: <Icon name="refresh" size="lg" />,
        note: "Asks the databases, Crossref first and then OpenAlex, for what each reference lacks: abstract, venue, volume, pages, publisher and identifiers. It fills only what is missing. A field you typed or cleared is never replaced.",
      }}
      onCancel={onClose}
    >
      {precount !== undefined && (
        <p className="precount">
          <span>
            <b>{precount.notEnriched}</b> references are not enriched
          </span>
          <span>
            <b>{precount.lookable}</b> can be looked up by DOI
          </span>
          <span>
            <b>{precount.skipped}</b> have no DOI and are skipped
          </span>
        </p>
      )}
      <TaskRun
        label="Enriching references"
        state={task?.state}
        done={progress?.done ?? 0}
        total={progress?.total ?? precount?.lookable ?? 0}
        current={progress?.current ?? []}
        verb="Looking up"
        error={task?.error}
        counts={[
          { tone: "on", icon: "check-circle", label: "Enriched", value: counts.enriched },
          {
            tone: "off",
            icon: "minus-circle",
            label: "Nothing to add",
            value: counts.nothing_to_add,
          },
          { tone: "warn", icon: "alert", label: "Not found", value: counts.not_found },
          { tone: "error", icon: "x-circle", label: "Failed", value: counts.failed },
        ]}
      />
      <p className="note">
        <Icon name="info" />
        <span>
          References are looked up one after another. Closing this window keeps it running; the task
          lives in the server. <b>Cancel</b> stops after the reference in progress; what was
          recorded stays. Running it again skips what is already enriched.
        </span>
      </p>
      {!finished && (
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            <Icon name="x" />
            Cancel
          </button>
        </div>
      )}
    </Modal>
  );
}

/** The toolbar's Enrich references: starts a pass for the shown library and follows it, like Get full texts. */
export function useEnrichment(libraryId: string | null) {
  const bridge = useBridge();
  const scope = libraryId === null ? {} : { libraryId };
  const pass = useBackgroundPass<EnrichmentTask>("enrichment", libraryId, () =>
    bridge.request("library.enrichments.start", scope),
  );
  // The count is only for the dialog: asking before it opens would also ask for a read-only library.
  const precount = useRequest("library.enrichments.preview", pass.open ? scope : null);
  useEvent("library.changed", precount.reload);
  const { task } = pass;
  return {
    error: pass.error,
    onClick: () => void pass.start(),
    dialog: pass.open
      ? {
          precount: precount.data,
          task,
          onCancel: () => {
            if (task !== undefined)
              void bridge.request("library.enrichments.cancel", { taskId: task.id });
          },
          onClose: pass.close,
        }
      : undefined,
  };
}

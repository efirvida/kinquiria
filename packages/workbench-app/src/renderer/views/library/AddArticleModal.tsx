import { useEffect, useMemo, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { Unavailable } from "../../ui/Unavailable";
import { KeywordPicker, type KeywordPickerItem } from "./KeywordPicker";
import { type AssignmentRow, authorYear } from "./taxonomy-editor";
import type { SourceRow } from "./types";

/**
 * Add article… (docs/design/mockups/taxonomy.html `.th-add`): the library's sources in the shared picker; those a person
 * already confirmed in the theme are disabled. Adding confirms each in the theme (`taxonomy.assign.add`).
 */
export function AddArticleModal({
  themeId,
  themeLabel,
  libraryId,
  assignments,
  onClose,
  onAdded,
}: {
  themeId: string;
  themeLabel: string;
  libraryId: string | undefined;
  /** The sources the theme holds now, with their states. */
  assignments: readonly AssignmentRow[];
  onClose(): void;
  onAdded(): void;
}) {
  const bridge = useBridge();
  const [sources, setSources] = useState<readonly SourceRow[]>();
  const [problem, setProblem] = useState<string>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the library's sources are read once, for this dialog
  useEffect(() => {
    let live = true;
    const read = async () => {
      const rows: SourceRow[] = [];
      for (let offset = 0; ; offset += 500) {
        const page = await bridge.request("library.sources", {
          ...(libraryId === undefined ? {} : { libraryId }),
          offset,
          limit: 500,
        });
        rows.push(...page.rows);
        if (rows.length >= page.total || page.rows.length === 0) return rows;
      }
    };
    // A change event drops the sources a read is still making (project_changed): read again.
    const attempt = (left: number): void => {
      read().then(
        (rows) => live && setSources(rows),
        (error: unknown) => {
          if (!live) return;
          if ((error as { code?: unknown } | null)?.code === "project_changed" && left > 0)
            attempt(left - 1);
          else setProblem(messageOf(error));
        },
      );
    };
    attempt(10);
    return () => {
      live = false;
    };
  }, [bridge, libraryId]);
  const confirmed = useMemo(
    () => new Set(assignments.filter((a) => a.state === "confirmed").map((a) => a.sourceRef)),
    [assignments],
  );
  const items = useMemo<KeywordPickerItem[]>(
    () =>
      (sources ?? []).map((row) => ({
        form: row.qualifiedRef,
        label: row.title,
        count: authorYear(row.firstAuthor, row.year),
      })),
    [sources],
  );
  const add = () => {
    setBusy(true);
    setProblem(undefined);
    (async () => {
      for (const ref of chosen)
        await bridge.request("taxonomy.assign.add", {
          ref,
          themeId,
          ...(libraryId === undefined ? {} : { libraryId }),
        });
    })()
      .then(onAdded, (error: unknown) => setProblem(messageOf(error)))
      .finally(() => setBusy(false));
  };
  return (
    <Modal
      title={`Add articles to ${themeLabel}`}
      labelledBy="th-add-title"
      className="th-add"
      onCancel={() => !busy && onClose()}
    >
      <h2 className="dialog-title" id="th-add-title">
        Add articles to {themeLabel}
      </h2>
      <p className="dialog-note">
        <Icon name="info" />
        Sources you add become confirmed in this theme. The addition is added to the theme’s
        history.
      </p>
      <div className="th-picker" id="th-add-picker">
        {sources === undefined && problem === undefined ? (
          <Unavailable title="Sources">The sources of the library are loading.</Unavailable>
        ) : sources === undefined ? null : (
          <KeywordPicker
            label="Sources of the library"
            items={items}
            chosen={chosen}
            filterId="th-add-filter"
            filterLabel="Filter sources"
            noMatch="No source matches."
            empty="Pick the sources to add."
            disabled={busy}
            takenBy={(form) => (confirmed.has(form) ? "here" : undefined)}
            takenText={() => "Already confirmed here"}
            onChange={setChosen}
          />
        )}
      </div>
      <p className="notice is-error" role="alert" hidden={problem === undefined}>
        {problem}
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" id="th-add-cancel" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          id="th-add-ok"
          disabled={busy || chosen.length === 0}
          onClick={add}
        >
          {chosen.length === 0 ? "Add" : `Add ${chosen.length}`}
        </button>
      </div>
    </Modal>
  );
}

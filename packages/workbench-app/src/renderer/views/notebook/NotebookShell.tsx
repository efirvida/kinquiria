import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { ConflictCard } from "../manuscript/ConflictCard";
import { CellView, type FocusRequest } from "./CellView";
import { SidePanel } from "./SidePanel";
import { baseName } from "./types";
import { useNotebook } from "./useNotebook";
import { useRuns } from "./useRuns";

/** The Notebooks activity: the project's notebooks beside the open one, cells full width. */
export function NotebookShell({ onStatus }: { onStatus(text: string | undefined): void }) {
  const doc = useNotebook();
  const runs = useRuns(doc.path, doc);
  const [selected, setSelected] = useState<string>();
  const [focus, setFocus] = useState<FocusRequest>();
  const [leaving, setLeaving] = useState<string>();
  const onFocused = useCallback(() => setFocus(undefined), []);

  const kernel =
    doc.kernel === undefined
      ? undefined
      : doc.kernel.available
        ? `Kernel: ${doc.kernel.language ?? "unknown language"} · ${runs.running ? "running" : "idle"}`
        : `No kernel: ${doc.kernel.reason ?? "none is attached"}`;
  useEffect(() => onStatus(kernel), [kernel, onStatus]);

  const rowsRef = useRef(doc.rows);
  rowsRef.current = doc.rows;

  const select = (path: string) => {
    if (path === doc.path) return;
    if (doc.dirty) setLeaving(path);
    else doc.select(path);
  };

  const add = (kind: "code" | "markdown") => {
    const key = doc.add(kind, selected);
    if (key !== undefined) {
      setSelected(key);
      setFocus({ key, target: "editor" });
    }
  };

  const { remove: removeRow, move, setText, clearOutput } = doc;
  const { run, cancel, discard } = runs;
  const remove = useCallback(
    (key: string, index: number) => {
      // The focus goes to the cell that takes its place, or the one before it.
      const rows = rowsRef.current;
      const next = rows[index + 1] ?? rows[index - 1];
      const gone = rows[index];
      if (gone) discard(gone);
      removeRow(key);
      if (next) setFocus({ key: next.key, target: "editor" });
    },
    [removeRow, discard],
  );
  const onMove = useCallback(
    (key: string, by: -1 | 1) => {
      move(key, by);
      setFocus({ key, target: by < 0 ? "up" : "down" });
    },
    [move],
  );
  const onClear = useCallback(
    (key: string) => {
      clearOutput(key);
      setFocus({ key, target: "editor" });
    },
    [clearOutput],
  );

  /** A button that disables itself drops the focus; the cell the person was in is where they were working. */
  const saveAndReturn = async (overwrite?: string) => {
    if (selected !== undefined) setFocus({ key: selected, target: "editor" });
    await doc.save(overwrite);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void doc.save();
    }
  };

  return (
    <>
      <SidePanel
        notebooks={doc.files.data}
        active={doc.path}
        error={doc.files.error}
        onSelect={select}
      />
      <main className="main" aria-label="Notebook" onKeyDown={onKeyDown}>
        {doc.path === undefined || doc.notebook === undefined ? (
          <>
            {doc.failure !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                {doc.failure}
              </p>
            )}
            <p className="empty">
              {doc.files.loading || doc.path !== undefined
                ? "Loading…"
                : "Add a .ipynb file to the project to open it here."}
            </p>
          </>
        ) : (
          <>
            <div className="nb-toolbar" role="toolbar" aria-label="Notebook actions">
              <span className="nb-path">{doc.path}</span>
              {doc.dirty && (
                <span
                  className="mod-dot"
                  title="Unsaved changes"
                  role="img"
                  aria-label="Unsaved changes"
                />
              )}
              <button
                className="btn btn-sm btn-primary"
                type="button"
                disabled={!doc.dirty || doc.saving}
                onClick={() => void saveAndReturn()}
              >
                <Icon name="check" />
                Save
              </button>
              <span className="tb-sep" aria-hidden="true" />
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                aria-label="Add code cell"
                onClick={() => add("code")}
              >
                <Icon name="plus" />
                Code
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                aria-label="Add Markdown cell"
                onClick={() => add("markdown")}
              >
                <Icon name="plus" />
                Markdown
              </button>
              <span className="grow" />
              <span className="chip">
                <span className="kdot" aria-hidden="true" />
                {kernel}
              </span>
            </div>
            {doc.failure !== undefined && (
              <p className="notice is-error nb-notice" role="alert">
                <Icon name="alert" />
                {doc.failure}
              </p>
            )}
            {doc.conflict && (
              <div className="nb-notice">
                <ConflictCard
                  busy={doc.saving}
                  onReload={() => void doc.reload()}
                  onOverwrite={() => void saveAndReturn(doc.conflict?.revision)}
                />
              </div>
            )}
            <div className="nb-scroll">
              <div className="nb">
                {doc.rows.length === 0 && (
                  <p className="empty">This notebook has no cells. Add one above.</p>
                )}
                {doc.rows.map((row, index) => (
                  <CellView
                    key={row.key}
                    row={row}
                    index={index}
                    count={doc.rows.length}
                    selected={row.key === selected}
                    dirty={doc.dirty}
                    run={runs.of(row)}
                    focus={focus?.key === row.key ? focus : undefined}
                    onFocused={onFocused}
                    onSelect={setSelected}
                    onText={setText}
                    onRun={run}
                    onCancel={cancel}
                    onMove={onMove}
                    onClear={onClear}
                    onDelete={remove}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </main>
      {leaving !== undefined && (
        <Modal title="Leave without saving?" alert onCancel={() => setLeaving(undefined)}>
          <p className="dialog-message">
            {doc.path === undefined ? "This notebook" : baseName(doc.path)} has changes that are not
            saved. Opening another notebook discards them.
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              data-autofocus
              onClick={() => setLeaving(undefined)}
            >
              Keep editing
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                doc.select(leaving);
                setLeaving(undefined);
              }}
            >
              Discard changes
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

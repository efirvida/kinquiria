import { useEffect, useMemo, useState } from "react";
import { languageOf } from "../../languages";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { TextEditor } from "../../ui/TextEditor";
import { useLegacyRead } from "../shared/legacyRead";
import type { ViewerProps } from "../types";
import { CsvTable, type TableEdit } from "./CsvTable";
import {
  addColumn,
  addRow,
  type Delimiter,
  removeColumn,
  removeRow,
  setCell,
  tableOf,
} from "./edit";

type Mode = "table" | "text";

/** The mode switch the viewer puts in the head, beside Copy path (files-csv-edit.html). */
function Modes({ mode, onMode }: { mode: Mode; onMode(mode: Mode): void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the mode switch as a div with role="group"
    <div className="seg" role="group" aria-label="Mode">
      <button type="button" aria-pressed={mode === "table"} onClick={() => onMode("table")}>
        <Icon name="table" size="sm" />
        Table
      </button>
      <button type="button" aria-pressed={mode === "text"} onClick={() => onMode("text")}>
        <Icon name="file-text" size="sm" />
        Text
      </button>
    </div>
  );
}

/**
 * A CSV or TSV as an editable table with the summary of its columns, or as text. Both modes edit the document's shared
 * buffer (ADR-0060 §5): a cell edit rewrites only that cell's bytes in it, and the host saves it. Above the edit limit the
 * buffer is not offered, and the table is only read, from the rows of the old read.
 */
export default function CsvViewer({ document, host, find }: ViewerProps) {
  const text = document.text;
  const editable = text !== undefined;
  const [mode, setMode] = useState<Mode>("table");
  const { contribute } = host;
  useEffect(
    () =>
      editable
        ? contribute({
            toolbar: <Modes mode={mode} onMode={setMode} />,
            hideSearch: mode === "text",
          })
        : () => {},
    [contribute, editable, mode],
  );
  const delimiter: Delimiter =
    document.read.format === "csv" && document.read.facts.delimiter === "\t" ? "\t" : ",";
  const table = useMemo(
    () => (text === undefined ? undefined : tableOf(text, delimiter)),
    [text, delimiter],
  );
  const { setText } = document;
  const edit = useMemo<TableEdit | undefined>(
    () =>
      text === undefined || table === undefined
        ? undefined
        : {
            setCell: (cell, value) => setText(setCell(text, delimiter, cell, value)),
            addRow: (after) => setText(addRow(text, delimiter, after)),
            removeRow: (row) => setText(removeRow(text, delimiter, row)),
            addColumn: (after) => setText(addColumn(text, delimiter, after, table.columns)),
            removeColumn: (col) => setText(removeColumn(text, delimiter, col)),
          },
    [text, table, delimiter, setText],
  );
  const name = baseName(document.path);
  const { read, error } = useLegacyRead(host, document.path, document.revision, !editable);

  if (text !== undefined && table !== undefined) {
    if (mode === "text")
      return (
        <div className="ed-scroll">
          <TextEditor
            path={document.path}
            value={text}
            language={languageOf(document.path)}
            readOnly={false}
            label={name}
            onChange={setText}
            onSave={() => void document.save()}
            onCursor={host.publishSelection}
          />
        </div>
      );
    return (
      <CsvTable
        name={name}
        content={{ ...table, totalRows: table.rows.length }}
        query={find}
        edit={edit}
      />
    );
  }
  if (read?.kind === "csv") return <CsvTable name={name} content={read} query={find} />;
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}

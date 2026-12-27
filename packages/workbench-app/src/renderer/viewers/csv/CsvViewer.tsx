import { useLingui } from "@lingui/react/macro";
import { useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { delimiterOf } from "../index";
import { TextBody } from "../shared/text/TextBody";
import { usePutFile } from "../shared/usePutFile";
import type { LiveContributions, ViewerProps } from "../types";
import { CsvChart } from "./CsvChart";
import { CsvTable } from "./CsvTable";
import { tableOf } from "./edit";
import { useRows } from "./useRows";
import { type TableEdit, useSheet } from "./useSheet";
import { useTableFacts } from "./useTableFacts";

type Mode = "table" | "text" | "chart";
/** How each table was last shown, while the application is open. */
const shown = new Map<string, Mode>();
const NO_COLUMNS: readonly string[] = [];

/**
 * A CSV or TSV as an editable table, or as text (files.html). Both edit the document's shared buffer (ADR-0060 §5): a cell
 * rewrites only its own bytes in it, and the host saves it. Above the edit limit the table is only read, and its rows come
 * page after page (ADR-0072 decision 9).
 */
export default function CsvViewer({ document, host, goTo }: ViewerProps) {
  const { t } = useLingui();
  const { path, text, setText, read } = document;
  const name = baseName(path);
  const [chosen, setChosen] = useState<Mode>(() => shown.get(path) ?? "table");
  // An answer of Search in files is a line of the text: the text is shown.
  const seen = useRef<typeof goTo>(undefined);
  const [asked, setAsked] = useState(false);
  if (seen.current !== goTo) {
    seen.current = goTo;
    if (goTo !== undefined && !asked) setAsked(true);
  }
  const mode = asked ? "text" : chosen;
  const modes: LiveContributions["modes"] = {
    list: [
      { id: "table", label: t`Table` },
      { id: "text", label: t`Text` },
      { id: "chart", label: t`Chart` },
    ],
    on: mode,
    select: (id) => {
      shown.set(path, id as Mode);
      setAsked(false);
      setChosen(id as Mode);
    },
  };

  // The text, not the file's name, says how it is split: a table whose separator was changed keeps its extension.
  const delimiter = delimiterOf(text, path);
  const table = useMemo(
    () => (text === undefined ? undefined : tableOf(text, delimiter)),
    [text, delimiter],
  );
  const facts = read.format === "csv" ? read.facts : undefined;
  const large = useRows(host, document, facts?.totalRows ?? 0, table === undefined);
  const edit = useMemo<TableEdit | undefined>(
    () =>
      text === undefined || read.limit !== undefined ? undefined : { text, delimiter, setText },
    [text, delimiter, setText, read.limit],
  );
  const sheet = useSheet({
    path,
    columns: table?.columns ?? facts?.columns ?? NO_COLUMNS,
    rows: table?.rows ?? large.rows,
    edit,
  });

  const about = useTableFacts(sheet, read.bytes);
  const put = usePutFile(host, path);
  const kind = path.slice(path.lastIndexOf(".") + 1).toUpperCase();

  if (mode === "text")
    return (
      <TextBody
        document={document}
        host={host}
        goTo={goTo}
        modes={modes}
        label={t`${name} as text`}
        menuName={t`More for this table`}
        kind={kind}
        facts={about}
      />
    );
  const shared = { name, kind, document, host, sheet, facts: about, modes, put: put.row };
  return (
    <>
      {put.notice}
      {large.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {large.error}
        </p>
      )}
      {mode === "chart" ? <CsvChart {...shared} /> : <CsvTable {...shared} />}
    </>
  );
}

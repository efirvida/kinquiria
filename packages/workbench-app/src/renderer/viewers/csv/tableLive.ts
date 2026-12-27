import { useLingui } from "@lingui/react/macro";
import type { MenuRow } from "../../ui/Menu";
import { delimiterName, encodingName, eolOf } from "../index";
import { encodingRow } from "../shared/encodingRow";
import type { DocumentHandle, LiveContributions } from "../types";
import type { useSheetMenus } from "./sheetMenus";
import type { Sheet } from "./useSheet";

/** What the table says and offers around itself, whether its rows or its chart are on screen. */
export function useTableLive({
  document,
  sheet: { edit, rows, columns },
  facts,
  modes,
  kind,
  menus,
  note,
  own: first = [],
}: {
  document: DocumentHandle;
  sheet: Sheet;
  facts: Pick<LiveContributions, "size" | "facts" | "columns">;
  modes: LiveContributions["modes"];
  /** "CSV", "TSV". */
  kind: string;
  menus: ReturnType<typeof useSheetMenus>;
  /** What was just done, said in the status bar. */
  note: string;
  /** What the menu of the file offers first, for what is on screen. */
  own?: readonly MenuRow[];
}): LiveContributions {
  const { t } = useLingui();
  return {
    modes,
    ...facts,
    ...(edit && {
      text: [encodingName(document.encoding), delimiterName(edit.delimiter), eolOf(edit.text)].join(
        ", ",
      ),
    }),
    kind: {
      text: `${rows.length} × ${columns.length} · ${kind}`,
      title: t`Kind of file`,
      rows: () => [...(edit ? [encodingRow(document)] : []), ...menus.kind()],
    },
    menu: {
      name: t`More for this table`,
      rows: (own) => [...first, ...menus.file, own.openIn, own.compare, menus.agent],
    },
    status: note === "" ? [] : [{ text: note, title: "", said: true }],
  };
}

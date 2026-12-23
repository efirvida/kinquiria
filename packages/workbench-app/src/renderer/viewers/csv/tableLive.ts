import { useLingui } from "@lingui/react/macro";
import { delimiterName, eolOf } from "../index";
import type { LiveContributions } from "../types";
import type { useSheetMenus } from "./sheetMenus";
import type { Sheet } from "./useSheet";

/** What the table says and offers around itself, whether its rows or its chart are on screen. */
export function useTableLive({
  sheet: { edit, rows, columns },
  facts,
  modes,
  kind,
  menus,
  note,
}: {
  sheet: Sheet;
  facts: Pick<LiveContributions, "size" | "facts">;
  modes: LiveContributions["modes"];
  /** "CSV", "TSV". */
  kind: string;
  menus: ReturnType<typeof useSheetMenus>;
  /** What was just done, said in the status bar. */
  note: string;
}): LiveContributions {
  const { t } = useLingui();
  return {
    modes,
    ...facts,
    ...(edit && { text: ["UTF-8", delimiterName(edit.delimiter), eolOf(edit.text)].join(", ") }),
    kind: {
      text: `${rows.length} × ${columns.length} · ${kind}`,
      title: t`Kind of file`,
      rows: menus.kind,
    },
    menu: {
      name: t`More for this table`,
      rows: (own) => [...menus.file, own.openIn, own.copyPath, menus.agent],
    },
    status: note === "" ? [] : [{ text: note, title: "", said: true }],
  };
}

import { useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { tableAndSize } from "../index";
import type { LiveContributions } from "../types";
import { isMissing } from "./sheet";
import type { Sheet } from "./useSheet";

/** What Details says of a table, in whichever mode it is shown. */
export function useTableFacts(
  { rows, columns }: Sheet,
  bytes: number,
): Pick<LiveContributions, "size" | "facts" | "columns"> {
  const { t, i18n } = useLingui();
  // Undefined while some rows are still on the server: a count of part of the file would be taken for the whole.
  const empty = useMemo(() => {
    let total = 0;
    for (let at = 0; at < rows.length; at++) {
      const row = rows[at];
      if (row === undefined) return undefined;
      for (const value of row) if (isMissing(value)) total++;
    }
    return total;
  }, [rows]);
  const cells = i18n.number(empty ?? 0);
  return {
    columns,
    size: tableAndSize(rows.length, columns.length, bytes),
    ...(empty !== undefined && {
      facts: [[t`Empty cells`, empty === 0 ? "0" : t`${cells}, shown as NA`]] as const,
    }),
  };
}

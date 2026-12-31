import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEvent, useRequest } from "../../bridge/bridge";

export type SaidOfColumn = Methods["columns.read"]["result"]["columns"][number];

/** What was said of the columns of this table (ADR-0097), as it is now. */
export function useSaidOfColumns(path: string) {
  const read = useRequest("columns.read", { path });
  useEvent("columns.changed", (changed) => {
    if (changed.path === path) read.reload();
  });
  return read;
}

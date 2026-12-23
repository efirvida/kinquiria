import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { go } from "../../route";
import { fileName } from "./library-import";
import { isWritable, type Location } from "./types";

export type BibReport = Pick<
  Methods["library.importFile"]["result"],
  "documents" | "alreadyInInbox" | "problems"
> & { readonly name: string };

export interface BibImport {
  start(): void;
  /** What the last file brought, or why it could not be read. */
  readonly report: BibReport | undefined;
  readonly error: string | undefined;
  dismiss(): void;
}

/** Importing a .bib file, from the side panel, the empty library or Documents to review. What it brings waits there. */
export function useBibImport(path: readonly Location[]): BibImport {
  const { t } = useLingui();
  const bridge = useBridge();
  const [report, setReport] = useState<BibReport>();
  const [error, setError] = useState<string>();
  const dismiss = () => {
    setReport(undefined);
    setError(undefined);
  };
  const start = async () => {
    dismiss();
    // The entries wait in Documents to review, where the person chooses their library; the server files them under one.
    const library = path.find(isWritable);
    try {
      if (library === undefined) throw new Error(t`No library here can be added to.`);
      if (!isDesktop()) throw new Error(t`Choosing a file needs the desktop app`);
      const picked = await desktop(bridge).request("dialog.chooseFile", {});
      if (picked === null) return;
      const done = await bridge.request("library.importFile", {
        path: picked,
        libraryId: library.id,
      });
      setReport({ ...done, name: fileName(picked) });
    } catch (failure) {
      setError(messageOf(failure));
    }
    go("imports");
  };
  return { start: () => void start(), report, error, dismiss };
}

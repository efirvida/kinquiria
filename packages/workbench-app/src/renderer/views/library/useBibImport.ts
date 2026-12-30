import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { go } from "../../route";
import { fileName } from "./library-import";
import { isWritable, type Location } from "./types";

type Read = Methods["library.importFile"]["result"];
/** The programs whose library is read as it is. */
export type Program = "zotero" | "endnote";
/** What an import brought to Documents to review, under the name of where it came from. */
export type ImportReport = Pick<Read, "documents" | "alreadyInInbox"> & {
  readonly name: string;
  /** The entries of a file that could not be read. */
  readonly problems?: readonly string[];
  /** How many PDFs came that were not here. */
  readonly pdfs?: number;
  /** How many notes and marks came with them. */
  readonly notes?: number;
  /** The references of another program whose PDF could not be copied. */
  readonly withoutPdf?: readonly string[];
  /** How many were not read, because the person stopped it. */
  readonly left?: number;
};

export interface BibImport {
  start(): void;
  /** Something else brought documents: they are shown with what it says of them. */
  arrived(report: ImportReport, aside?: boolean): void;
  /** What the last file brought, or why it could not be read. */
  readonly report: ImportReport | undefined;
  readonly error: string | undefined;
  dismiss(): void;
}

/** Importing a .bib file, from the side panel, the empty library or Documents to review. What it brings waits there. */
export function useBibImport(path: readonly Location[]): BibImport {
  const { t } = useLingui();
  const bridge = useBridge();
  const [report, setReport] = useState<ImportReport>();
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
  const arrived = (brought: ImportReport, aside = false) => {
    dismiss();
    setReport(brought);
    if (!aside) go("imports");
  };
  return { start: () => void start(), arrived, report, error, dismiss };
}

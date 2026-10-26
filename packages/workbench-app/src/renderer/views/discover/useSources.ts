import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { isWritable, type Location } from "../library/types";
import type { ImportState } from "./types";

/** The Electron-only native file dialog, asked through the bridge the way the folder dialog is. */
type Chooser = { request(method: "dialog.chooseFile", params: object): Promise<string | null> };

/** From imported sources: a file in the project, a writable library, and the import report. */
export function useSources(path: readonly Location[]) {
  const bridge = useBridge();
  const destinations = path.filter(isWritable);
  const [file, setFile] = useState("");
  const [chosen, setChosen] = useState("");
  const [state, setState] = useState<ImportState>({ state: "idle" });

  const destination = destinations.some((location) => location.id === chosen)
    ? chosen
    : (destinations[0]?.id ?? "");

  const run = async () => {
    const target = { file: file.trim(), libraryId: destination };
    setState({ state: "running" });
    try {
      const report = await bridge.request("library.importFile", {
        path: target.file,
        libraryId: target.libraryId,
      });
      setState({ state: "done", report, ...target });
    } catch (error) {
      setState({ state: "failed", error: messageOf(error) });
    }
  };

  // The report names sources by id; the library knows their titles.
  const done = state.state === "done" ? state : undefined;
  const sources = useRequest(
    "library.sources",
    done === undefined ? null : { libraryId: done.libraryId, limit: 500 },
  );
  useEvent("library.changed", sources.reload);
  const titles = new Map((sources.data?.rows ?? []).map((row) => [row.sourceId, row.title]));

  return {
    file,
    setFile,
    canChoose: window.workbench !== undefined,
    choose: () =>
      (bridge as unknown as Chooser).request("dialog.chooseFile", {}).then(
        (picked) => picked && setFile(picked),
        () => undefined,
      ),
    destinations,
    destination,
    setDestination: setChosen,
    state,
    canImport: file.trim() !== "" && destination !== "" && state.state !== "running",
    run,
    titles,
  };
}

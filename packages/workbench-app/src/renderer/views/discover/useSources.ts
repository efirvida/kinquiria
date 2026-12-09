import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goImport } from "../../route";
import { isWritable, type Location } from "../library/types";
import type { ImportState } from "./types";
import type { Operations } from "./useOperation";

type Chooser = { request(method: "dialog.chooseFile", params: object): Promise<string | null> };

/** One destination owns file imports, search imports and accepted expansion candidates. */
export function useSources(path: readonly Location[], operations: Operations) {
  const bridge = useBridge();
  const destinations = path.filter(isWritable);
  const [chosen, setChosen] = useState("");
  const [state, setState] = useState<ImportState>({ state: "idle" });
  const [version, setVersion] = useState(0);
  const [seeds, setSeeds] = useState(0);
  const [seedError, setSeedError] = useState<string>();
  const destination = destinations.some((location) => location.id === chosen)
    ? chosen
    : (destinations[0]?.id ?? "");
  useEvent("library.changed", () => setVersion((v) => v + 1));
  // library.sources deliberately carries no identifiers. Read the source metadata, never infer DOI seeds from a count.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version reloads identifiers after imports and library.changed
  useEffect(() => {
    let current = true;
    setSeeds(0);
    if (!destination) return;
    const read = async () => {
      let offset = 0;
      let total = 0;
      let count = 0;
      do {
        const page = await bridge.request("library.sources", {
          libraryId: destination,
          offset,
          limit: 100,
        });
        total = page.total;
        const details = await Promise.all(
          page.rows.map((row) =>
            bridge.request("library.source", { qualifiedRef: row.qualifiedRef }),
          ),
        );
        count += details.filter((source) =>
          source.metadata.identifiers.some(
            (id) => id.scheme.toLowerCase() === "doi" && id.value.trim(),
          ),
        ).length;
        offset += page.rows.length;
        if (!page.rows.length) break;
      } while (offset < total && current);
      if (current) {
        setSeeds(count);
        setSeedError(undefined);
      }
    };
    void read().catch((failure) => {
      if (current) setSeedError(messageOf(failure));
    });
    return () => {
      current = false;
    };
  }, [bridge, destination, version]);

  const run = async (file: string) => {
    if (!destination) {
      setState({ state: "failed", error: "No library in the path accepts imports." });
      return;
    }
    // A reference file or a single PDF is imported here, with its own report; anything else is a folder.
    if (!/\.(bib|ris|json|pdf)$/i.test(file)) {
      goImport(file);
      return;
    }
    const target = { file, libraryId: destination };
    setState({ state: "running" });
    try {
      const report = await bridge.request("library.importFile", {
        path: file,
        libraryId: destination,
      });
      setState({ state: "done", report, ts: new Date().toISOString(), ...target });
      setVersion((v) => v + 1);
    } catch (failure) {
      setState({ state: "failed", error: messageOf(failure) });
    }
  };
  const choose = async () => {
    try {
      const picked = await (bridge as unknown as Chooser).request("dialog.chooseFile", {});
      if (picked) await run(picked);
    } catch (failure) {
      setState({ state: "failed", error: messageOf(failure) });
    }
  };
  const expansions = useRequest("discover.expansions", {});
  useEvent("discover.changed", expansions.reload);
  const latest = expansions.data?.expansions.slice().sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const detail = useRequest("discover.expansion", latest ? { expansionId: latest.id } : null);
  useEvent("discover.changed", detail.reload);
  const [direction, setDirection] = useState<"references" | "citations" | "both">("both");
  const [depth, setDepth] = useState(1);
  const [budget, setBudget] = useState("500");
  const [expanding, setExpanding] = useState(false);
  const [expandError, setExpandError] = useState<string>();
  const expand = async () => {
    if (!destination || expanding) return;
    const requests = Number(budget);
    if (!Number.isInteger(requests) || requests < 1) {
      setExpandError("Budget must be a positive whole number of requests.");
      return;
    }
    setExpanding(true);
    setExpandError(undefined);
    try {
      await operations.run(
        {
          kind: "expand",
          title: "Expanding from your seeds",
          over: "Expansion cancelled",
          sub: `${direction === "both" ? "Both directions" : direction === "references" ? "References" : "Citations"} · depth ${depth}`,
          rows: [
            { name: "Requests used", state: "asking", returned: 0, asked: requests },
            { name: "Works fetched", state: "asking", returned: 0 },
          ],
        },
        (searchId) =>
          bridge.request("discover.expand", {
            libraryId: destination,
            direction,
            depth,
            budget: requests,
            searchId,
          }),
      );
      expansions.reload();
      detail.reload();
    } catch (failure) {
      setExpandError(messageOf(failure));
    } finally {
      setExpanding(false);
    }
  };
  return {
    destinations,
    destination,
    setDestination: setChosen,
    state,
    canChoose: window.workbench !== undefined,
    choose,
    run,
    seeds,
    seedError,
    direction,
    setDirection,
    depth,
    setDepth,
    budget,
    setBudget,
    expand,
    expanding,
    expansion: detail.data?.expansion ?? latest,
    candidates: detail.data?.candidates ?? [],
    hidden: detail.data?.hidden ?? [],
    error: expandError ?? expansions.error ?? detail.error,
    reloadExpansion: detail.reload,
  };
}
export type Sources = ReturnType<typeof useSources>;

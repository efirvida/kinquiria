import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { useDebounced } from "../../ui/useDebounced";
import type { Parsed, Provider, SearchState } from "./types";

export interface Build {
  text: string;
  setText(text: string): void;
  providers: readonly Provider[];
  providersError: string | undefined;
  selected: readonly Provider[];
  toggle(id: string, on: boolean): void;
  /** The answer for the text as it stands now; absent while the person is still typing. */
  parsed: Parsed | undefined;
  canSearch: boolean;
  search: SearchState;
  run(): Promise<void>;
}

/** The manual builder: the typed query, the providers left in, live parsing and the search itself. */
export function useBuild(): Build {
  const bridge = useBridge();
  const providers = useRequest("discover.providers", {});
  const [text, setText] = useState("");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState<SearchState>({ state: "idle" });

  const typed = text.trim();
  const settled = useDebounced(typed, 250);
  const parsed = useRequest("discover.parse", settled === "" ? null : { text: settled });
  // An answer is about the settled text; while the person is still typing it describes an older one.
  const current = settled === typed && !parsed.loading ? parsed.data : undefined;

  const all: readonly Provider[] = providers.data?.providers ?? [];
  const selected = all.filter((provider) => !left.has(provider.id));

  const toggle = (id: string, on: boolean) =>
    setLeft((known) => {
      const next = new Set(known);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async () => {
    setSearch({ state: "running" });
    try {
      const result = await bridge.request("discover.search", {
        query: typed,
        providers: selected.map((provider) => provider.id),
      });
      setSearch({ state: "done", result });
    } catch (error) {
      setSearch({ state: "failed", error: messageOf(error) });
    }
  };

  return {
    text,
    setText,
    providers: all,
    providersError: providers.error,
    selected,
    toggle,
    parsed: current,
    canSearch: current?.ok === true && selected.length > 0 && search.state !== "running",
    search,
    run,
  };
}

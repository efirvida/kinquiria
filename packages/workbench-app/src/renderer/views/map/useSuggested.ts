import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { Edge, Node } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { EdgeData } from "./canvas";
import type { MapSession } from "./useMapSession";

export type SuggestedCard = Methods["map.suggestions"]["result"]["cards"][number];
/** A card the agent suggests, as the canvas draws it: beside the map's own, never one of them (map.html `.nd.is-proposed`). */
export type SuggestedNode = Node<{ suggested: SuggestedCard }, "suggested">;
export type SuggestedEdge = Edge<EdgeData>;

const PREFIX = "suggested:";
export const suggestedId = (proposalId: string): string => `${PREFIX}${proposalId}`;
export const proposalOf = (id: string): string => id.slice(PREFIX.length);
export const isSuggested = (id: string | undefined): boolean => id?.startsWith(PREFIX) === true;

/**
 * The cards the agent suggests for the open map (ADR-0033). They are drawn over the map and kept apart from it, so no edit,
 * copy or save of the map takes them along; the server writes the note and its card when the person accepts.
 */
export function useSuggested(session: MapSession) {
  const bridge = useBridge();
  const { path, dirty, save } = session;
  const { data, reload } = useRequest("map.suggestions", path === undefined ? null : { path });
  useEvent("suggestions.changed", reload);
  useEvent("map.changed", reload);
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const cards = useMemo(() => (path === undefined ? [] : (data?.cards ?? [])), [path, data]);

  // One thing is selected at a time: a card or a line of the map takes the place of a suggestion.
  const other =
    session.nodes.some(({ selected }) => selected) ||
    session.edges.some(({ selected }) => selected);
  useEffect(() => {
    if (other) setChosen(undefined);
  }, [other]);
  const selected = other ? undefined : cards.find(({ proposalId }) => proposalId === chosen);

  const nodes = useMemo(
    () =>
      cards.map((suggested): SuggestedNode => {
        const { x, y, width, height } = suggested.place;
        return {
          id: suggestedId(suggested.proposalId),
          type: "suggested",
          position: { x, y },
          width,
          height,
          measured: { width, height },
          selected: suggested === selected,
          draggable: false,
          connectable: false,
          zIndex: 2,
          data: { suggested },
        };
      }),
    [cards, selected],
  );
  const edges = useMemo(
    () =>
      cards.flatMap(({ proposalId, to, label }): SuggestedEdge[] => {
        const id = suggestedId(proposalId);
        return to === undefined
          ? []
          : [
              {
                id,
                source: id,
                target: to,
                sourceHandle: "bottom",
                targetHandle: "top",
                selectable: false,
                focusable: false,
                data: {
                  edge: {
                    id,
                    fromNode: id,
                    toNode: to,
                    ...(label === undefined ? {} : { label }),
                  },
                  agent: true,
                },
              },
            ];
      }),
    [cards],
  );

  const decide = useCallback(
    async (proposalId: string, decision: "accept" | "reject") => {
      setBusy(true);
      setFailure(undefined);
      try {
        // The card goes into the file: what the person did to the map and is not in it yet goes first.
        const reason = decision === "accept" && dirty ? await save() : undefined;
        if (reason !== undefined) throw new Error(reason);
        await bridge.request("agent.suggestion.decide", { proposalId, decision, confirmed: true });
        setChosen(undefined);
      } catch (error) {
        setFailure(messageOf(error));
      }
      setBusy(false);
      reload();
    },
    [bridge, dirty, save, reload],
  );

  return { cards, nodes, edges, selected, select: setChosen, decide, busy, failure };
}
export type Suggestions = ReturnType<typeof useSuggested>;

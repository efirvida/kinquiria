/**
 * The cards the agent suggests for a map (ADR-0033, ADR-0014 decision 5). Each is a note that waits to be accepted, with the
 * map it is for and the card it is joined to. The map's file knows nothing of it until the person accepts: then the note is
 * written and its card takes the place it was drawn in.
 */
import { randomBytes } from "node:crypto";
import type { ProposalCard } from "@kinquiria/core";
import type { createMapService } from "./map.js";
import type { Methods } from "./methods.js";

type Read = Methods["map.read"]["result"];
type Node = NonNullable<Read["canvas"]["nodes"]>[number];
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const SIZE = { width: 260, height: 150 } as const;
const GAP = 64;

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width + 16 &&
  b.x < a.x + a.width + 16 &&
  a.y < b.y + b.height + 16 &&
  b.y < a.y + a.height + 16;

/** A free place near the card it is joined to, or beside everything when it is joined to none. */
export function freePlace(taken: readonly Box[], near: Box | undefined): Box {
  const from = near ?? taken[0] ?? { x: 0, y: 0, width: 0, height: 0 };
  for (let ring = 0; ring < 40; ring++) {
    const dx = ring * (SIZE.width + 24);
    const dy = ring * (SIZE.height + 24);
    const middle = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const up = Math.round(from.y - SIZE.height - GAP - dy);
    const down = Math.round(from.y + from.height + GAP + dy);
    const left = Math.round(from.x - SIZE.width - GAP - dx);
    const right = Math.round(from.x + from.width + GAP + dx);
    const x = Math.round(middle.x - SIZE.width / 2);
    const y = Math.round(middle.y - SIZE.height / 2);
    for (const at of [
      { x: right, y: up },
      { x, y: up },
      { x: left, y: up },
      { x: right, y },
      { x: left, y },
      { x: right, y: down },
      { x, y: down },
      { x: left, y: down },
    ])
      if (!taken.some((box) => overlap({ ...at, ...SIZE }, box))) return { ...at, ...SIZE };
  }
  return { x: from.x, y: from.y, ...SIZE };
}

/** What a card says, to find it by its words. */
const wordsOf = (read: Read, node: Node): string => {
  const embed = read.embeds[node.id];
  const said = embed?.kind === "note" ? embed.title : (node.text ?? node.label ?? node.file ?? "");
  return String(said)
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
};

export function createMapSuggestions(options: {
  readonly map: Pick<ReturnType<typeof createMapService>, "read" | "save">;
  /** The suggested cards that wait, for one map. */
  readonly waiting: (map: string) => readonly {
    readonly id: string;
    readonly card: ProposalCard;
    readonly title: string;
    readonly text: string;
    readonly why?: string;
  }[];
}) {
  /** Where each card that waits is drawn: they do not cover the map's cards, nor each other. */
  const places = (read: Read, waiting: ReturnType<typeof options.waiting>) => {
    // A frame holds cards; it takes no place of its own.
    const taken: Box[] = (read.canvas.nodes ?? []).filter(({ type }) => type !== "group");
    return waiting.map((one) => {
      const near = read.canvas.nodes?.find(({ id }) => id === one.card.to);
      const place = freePlace(taken, near);
      taken.push(place);
      return { ...one, place, joined: near !== undefined };
    });
  };

  return {
    async list({
      path,
    }: Methods["map.suggestions"]["params"]): Promise<Methods["map.suggestions"]["result"]> {
      const waiting = options.waiting(path);
      if (waiting.length === 0) return { cards: [] };
      const read = await options.map.read({ path });
      return {
        cards: places(read, waiting).map(({ id, card, title, text, why, place, joined }) => ({
          proposalId: id,
          title,
          text,
          place,
          ...(why === undefined ? {} : { why }),
          ...(joined && card.to !== undefined ? { to: card.to } : {}),
          ...(card.label === undefined ? {} : { label: card.label }),
          ...(card.reference === undefined ? {} : { reference: card.reference }),
          ...(card.page === undefined ? {} : { page: card.page }),
        })),
      };
    },

    /** The card the agent means, by its id or by its words; an error that lists the cards otherwise. */
    async cardNamed(path: string, named: string): Promise<string> {
      const read = await options.map.read({ path });
      const nodes = read.canvas.nodes ?? [];
      const wanted = named.replace(/\s+/g, " ").trim().toLowerCase();
      const is = (test: (words: string) => boolean) =>
        nodes.filter((node) => test(wordsOf(read, node).toLowerCase()));
      const found =
        nodes.find(({ id }) => id === named) ??
        [is((words) => words === wanted), is((words) => words.includes(wanted))].find(
          ({ length }) => length === 1,
        )?.[0];
      if (found !== undefined) return found.id;
      const cards = nodes
        .slice(0, 60)
        .map((node) => `${node.id}: ${wordsOf(read, node).slice(0, 80)}`);
      throw new Error(
        `No single card of the map is called so. Give the id of one of its cards:\n${cards.join("\n")}`,
      );
    },

    /**
     * Puts the note that was accepted on its map, where it was drawn. `before`: where it waited, read before the decision.
     * A map that is gone or cannot be read keeps the note and gets no card.
     */
    async placeOf(proposalId: string, card: ProposalCard): Promise<Box | undefined> {
      try {
        const read = await options.map.read({ path: card.map });
        return places(read, options.waiting(card.map)).find(({ id }) => id === proposalId)?.place;
      } catch {
        return undefined;
      }
    },
    async put(note: string, card: ProposalCard, place: Box): Promise<void> {
      const { canvas, revision } = await options.map.read({ path: card.map });
      const nodes = canvas.nodes ?? [];
      const id = randomBytes(8).toString("hex");
      const joined = nodes.some((node) => node.id === card.to);
      await options.map.save({
        path: card.map,
        baseRevision: revision,
        canvas: {
          ...canvas,
          nodes: [...nodes, { id, type: "file", file: note, ...place }],
          edges: [
            ...(canvas.edges ?? []),
            ...(joined
              ? [
                  {
                    id: randomBytes(8).toString("hex"),
                    fromNode: id,
                    toNode: card.to as string,
                    ...(card.label === undefined ? {} : { label: card.label }),
                  },
                ]
              : []),
          ],
        },
      });
    },
  };
}

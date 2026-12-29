import { useLingui } from "@lingui/react/macro";
import { useCallback, useMemo } from "react";
import { shortName } from "../../pdf/anchor";
import { type Card, cardOf, firstWords, type MapNode } from "../../ui/canvas";
import type { IconName } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { plainWords } from "../../ui/plain-words.ts";
import { type ReferenceFacts, useReferences } from "../../ui/useReferences";
import { KIND } from "../notes/note-kind";
import { kindOfNote, type NoteEntry } from "../notes/note-list";
import type { ClaimRow } from "../notes/useClaims";

/** What the cards of a map stand for: the notes, the claims and the references they name, and how each card is called. */
export function useCards(
  nodes: readonly MapNode[],
  notes: readonly NoteEntry[],
  claims: ReadonlyMap<string, ClaimRow>,
) {
  const { t, i18n } = useLingui();
  const cards = useMemo(() => new Map(nodes.map(({ id, data }) => [id, cardOf(data)])), [nodes]);
  const references = useReferences(
    [...cards.values()].flatMap((card) => (card.kind === "reference" ? [card.ref] : [])),
  );
  const byPath = useMemo(() => new Map(notes.map((note) => [note.path, note])), [notes]);
  const embeds = useMemo(
    () => new Map(nodes.map(({ id, data }) => [id, data.embed] as const)),
    [nodes],
  );
  /** The icon and the word of a card's kind. */
  const kindOf = useCallback(
    (card: Card): { readonly icon: IconName; readonly label: string } => {
      switch (card.kind) {
        case "text":
          return { icon: "file-text", label: t`Text` };
        case "reference":
          return { icon: "library", label: t`Reference` };
        case "claim":
          return { icon: "target", label: t`Claim` };
        case "note": {
          const note = byPath.get(card.path);
          if (note === undefined) return { icon: "file-text", label: t`Note` };
          const kind = KIND[kindOfNote(note)];
          return {
            // A card with the passage of a source has the mark of a quotation (map.html).
            icon: kindOfNote(note) === "source" ? "quote" : kind.icon,
            label:
              kindOfNote(note) === "free" && note.by === "person"
                ? t`Your note`
                : i18n._(kind.name),
          };
        }
        case "image":
          return { icon: "image", label: t`Image` };
        case "file":
          return { icon: "file", label: t`File` };
        case "missing":
          return { icon: "alert", label: t`Missing file` };
        case "link":
          return { icon: "link", label: t`Link` };
        case "group":
          return { icon: "frame", label: t`Group` };
      }
    },
    [t, i18n, byPath],
  );
  /** What a card is called: its title, its first words, its file. */
  const nameOf = useCallback(
    (id: string): string => {
      const card = cards.get(id);
      if (card === undefined) return "";
      switch (card.kind) {
        case "text":
          return firstWords(card) || t`Empty card`;
        case "reference": {
          const facts = references.get(card.ref);
          return shortName(facts?.metadata, { title: facts?.metadata.title, name: card.ref });
        }
        case "claim": {
          const claim = claims.get(card.id);
          return claim === undefined ? card.id : `${card.id} · ${claim.text}`;
        }
        case "note": {
          const embed = embeds.get(id);
          return (
            byPath.get(card.path)?.title ??
            (embed?.kind === "note" ? embed.title : baseName(card.path))
          );
        }
        case "link":
          return card.url;
        case "group":
          return card.label || t`Group`;
        default:
          return baseName(card.path);
      }
    },
    [t, cards, references, claims, byPath, embeds],
  );
  /** The note a `[[link]]` names, by its title or its file. */
  const noteNamed = useCallback(
    (target: string): NoteEntry | undefined => {
      const form = plainWords(target);
      return notes.find(({ title, name }) => plainWords(title) === form || name === target);
    },
    [notes],
  );
  return { cards, references, claims, notes: byPath, kindOf, nameOf, noteNamed };
}
export type MapCards = ReturnType<typeof useCards>;

/** "Composite Structures · 2019 · cited by 143", of what is known. */
export function useReferenceLine(): (facts: ReferenceFacts, year?: boolean) => string {
  const { t, i18n } = useLingui();
  return ({ metadata }, year = true) =>
    [
      metadata.venue,
      year ? metadata.year : undefined,
      metadata.citedBy === undefined
        ? undefined
        : t`cited by ${i18n.number(metadata.citedBy.count)}`,
    ]
      .filter((part) => part !== undefined)
      .join(" · ");
}

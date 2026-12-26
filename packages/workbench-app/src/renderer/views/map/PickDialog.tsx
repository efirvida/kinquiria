import { useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { shortName } from "../../pdf/anchor";
import { type Choice, ChooseDialog } from "../../ui/ChooseDialog";
import { claimText, type NewCard, referenceText } from "../../ui/canvas";
import { baseName } from "../../ui/paths";
import { NO_FILTER, type NoteEntry, shownNotes } from "../notes/note-list";
import { normalForm } from "../notes/note-tags";
import { wordsOf } from "../notes/note-text";
import type { ClaimRow } from "../notes/useClaims";

export type PickKind = "note" | "reference" | "claim" | "file";
interface Row extends Choice {
  readonly card: NewCard;
}

/** Images are what a map mostly takes: they are read first, each kind in the order the project has it. */
const imagesFirst = <T extends { readonly path: string }>(files: readonly T[]): readonly T[] => [
  ...files.filter(({ path }) => IMAGE.test(path)),
  ...files.filter(({ path }) => !IMAGE.test(path)),
];

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const TABLE = /\.(?:csv|tsv|xlsx?)$/i;
/** How many rows are listed; the rest are found by typing. */
const MOST = 50;

/** Chooses a thing of the project to put on the map (map-page.js `choose`): a note, a reference, a claim, an image or a file. */
export function PickDialog({
  kind,
  notes,
  claims,
  onPick,
  onClose,
}: {
  kind: PickKind;
  notes: readonly NoteEntry[];
  claims: ReadonlyMap<string, ClaimRow>;
  onPick(card: NewCard): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  // The library and the files are searched by the server, once the person stops typing.
  useEffect(() => {
    const timer = setTimeout(() => setAsked(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);
  const sources = useRequest(
    "library.sources",
    kind === "reference" ? { limit: MOST, ...(asked === "" ? {} : { filter: asked }) } : null,
  );
  // With nothing typed, every file whose name has an extension.
  const files = useRequest(
    "files.find",
    kind === "file" ? { query: asked === "" ? "." : asked, limit: MOST } : null,
  );
  const { title, search } = {
    note: { title: t`Add a note`, search: t`Search your notes` },
    reference: { title: t`Add a reference`, search: t`Search your library` },
    claim: { title: t`Add a claim`, search: t`Search your claims` },
    file: { title: t`Add an image or a file`, search: t`Search the project` },
  }[kind];
  const rows = useMemo((): readonly Row[] => {
    const wanted = normalForm(query);
    const has = (...words: string[]) => normalForm(words.join(" ")).includes(wanted);
    switch (kind) {
      case "note":
        return shownNotes(notes, NO_FILTER, "when")
          .filter((note) => has(note.title, note.place?.label ?? "", ...note.tags))
          .slice(0, MOST)
          .map(({ path, title, text, place }) => ({
            key: path,
            name: title,
            meta: place?.label ?? t`Note`,
            card: { file: path, embed: { kind: "note", title, excerpt: wordsOf(text) } },
          }));
      case "claim":
        return [...claims.values()]
          .filter(({ id, text }) => has(id, text))
          .slice(0, MOST)
          .map(({ id, text }) => ({
            key: id,
            name: id,
            meta: text,
            card: { text: claimText(id) },
          }));
      case "reference":
        return (sources.data?.rows ?? []).map(({ qualifiedRef, title, firstAuthor, year }) => ({
          key: qualifiedRef,
          name: shortName(
            { authors: firstAuthor === undefined ? [] : [firstAuthor], year },
            { title },
          ),
          meta: title,
          card: { text: referenceText(qualifiedRef) },
        }));
      case "file":
        return imagesFirst(files.data?.files ?? []).map(({ path }) => ({
          key: path,
          name: path,
          meta: IMAGE.test(path) ? t`Image` : TABLE.test(path) ? t`Table` : t`File`,
          card: {
            file: path,
            embed: IMAGE.test(path)
              ? { kind: "image" }
              : /\.md$/i.test(path)
                ? { kind: "note", title: baseName(path), excerpt: "" }
                : { kind: "file", mediaType: "application/octet-stream" },
          },
        }));
    }
  }, [kind, query, notes, claims, sources.data, files.data, t]);
  return (
    <ChooseDialog
      title={title}
      search={search}
      action={t`Add to the map`}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={sources.loading || files.loading}
      failure={sources.error ?? files.error}
      onPick={({ card }) => onPick(card)}
      onClose={onClose}
    />
  );
}

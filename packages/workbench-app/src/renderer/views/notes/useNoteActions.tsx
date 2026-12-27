import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { type NoteUse, refusalOf, useBridge } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import { goFile, mapHref } from "../../route";
import { Ask } from "../../ui/Ask";
import { copyText } from "../../ui/clipboard";
import { type Insertable, putInManuscript } from "../../ui/into-manuscript";
import type { MenuRow } from "../../ui/Menu";
import { ClaimFromDialog } from "./ClaimFromDialog";
import {
  DeleteNoteDialog,
  InUseDialog,
  OfferTagDialog,
  RenameNoteDialog,
  ShareNoteDialog,
} from "./NoteDialogs";

/** What the actions need to know of a note. */
export interface NoteSubject {
  readonly path: string;
  readonly title: string;
  readonly uses: number;
  /** A map that has it on its canvas. */
  readonly map?: string | undefined;
  /** It is on a passage of a reference, so a claim can rest on it. */
  readonly passage: boolean;
  /** It is on a source of a library, which can hold it for the other projects. */
  readonly onSource: boolean;
  /** What a manuscript names to have it; nothing for a note on what a manuscript cannot show. */
  readonly insert?: { readonly kind: Insertable["kind"]; readonly id: string } | undefined;
  /** A tag of it that is not in the vocabulary (`ownTag`). */
  readonly tag?: string | undefined;
  /** How it is deleted, where it is more than its file (a mark on a PDF). */
  remove?(): Promise<unknown>;
}

type Asked =
  | { readonly kind: "rename" | "delete" | "claim" | "share"; readonly note: NoteSubject }
  | { readonly kind: "offer"; readonly tag: string }
  | { readonly kind: "not-put"; readonly reason: string }
  | { readonly kind: "in-use"; readonly note: NoteSubject; readonly uses: readonly NoteUse[] };

/**
 * What a person can do with a note wherever it is shown (note-parts.js `rows`): the rows of its "…" and of its right
 * click, its keys, and their dialogs. The notes list, the map and the reader ask the same.
 */
export function useNoteActions(
  onDeleted?: (path: string) => void,
  /** Runs before a dialog that rewrites the note's file: what the person wrote in it is saved first. */
  before?: (path: string) => Promise<unknown>,
) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asked, setAsked] = useState<Asked>();
  const close = () => setAsked(undefined);

  const remove = async (note: NoteSubject) => {
    const { backlinks } = await bridge.request("notes.read", { path: note.path });
    // What was said in a conversation does not rest on the note.
    const uses = backlinks.filter(({ kind }) => kind !== "conversation");
    setAsked(uses.length === 0 ? { kind: "delete", note } : { kind: "in-use", note, uses });
  };
  const put = async (note: NoteSubject) => {
    const { insert } = note;
    if (insert === undefined) return;
    try {
      await before?.(note.path);
      await putInManuscript(
        bridge.request,
        () => ({ kind: insert.kind, chosen: insert.id }),
        goFile,
      );
    } catch (error) {
      setAsked({ kind: "not-put", reason: messageOf(error) });
    }
  };
  const saved = (kind: "rename" | "share") => (note: NoteSubject) =>
    void Promise.resolve(before?.(note.path)).then(() => setAsked({ kind, note }));
  const rename = saved("rename");
  const rows = (
    note: NoteSubject,
    { inMap = false, inReader = false }: { inMap?: boolean; inReader?: boolean } = {},
  ): readonly MenuRow[] => [
    ...(inMap
      ? []
      : [
          {
            label: t`Open in map`,
            icon: "network" as const,
            ...(note.map === undefined
              ? { reason: t`No map has this note yet` }
              : { href: mapHref(note.map, note.path) }),
          },
        ]),
    {
      label: t`Make a claim from it…`,
      icon: "target",
      ...(note.passage
        ? { run: () => setAsked({ kind: "claim", note }) }
        : { reason: t`A claim rests on a passage of a reference, and this note is not on one` }),
    },
    {
      label: t`Put in the manuscript…`,
      icon: "file-text",
      ...(note.insert === undefined
        ? { reason: t`A manuscript cannot show what this note is on` }
        : { run: () => void put(note) }),
    },
    { label: t`Copy link`, icon: "link", run: () => void copyText(`[[${note.title}]]`) },
    ...(note.tag === undefined
      ? []
      : [
          {
            label: t`Add “${note.tag}” to the vocabulary…`,
            icon: "tag" as const,
            run: () => setAsked({ kind: "offer", tag: note.tag as string }),
          },
        ]),
    "-",
    ...(inReader
      ? []
      : [{ label: t`Rename…`, icon: "pencil" as const, keys: "F2", run: () => rename(note) }]),
    {
      label: t`Share…`,
      icon: "upload",
      ...(note.onSource
        ? { run: () => saved("share")(note) }
        : { reason: t`Only a note on a source of a library can be read by other projects` }),
    },
    { label: t`Delete…`, icon: "trash", keys: t`Del`, run: () => void remove(note) },
  ];
  const dialog: ReactNode =
    asked === undefined ? null : asked.kind === "in-use" ? (
      <InUseDialog title={asked.note.title} uses={asked.uses} onClose={close} />
    ) : asked.kind === "not-put" ? (
      <Ask
        title={t`The note was not put in the manuscript`}
        note={asked.reason}
        actions={[{ label: t`Close`, look: "primary", focus: true, run: close }]}
        onCancel={close}
      />
    ) : asked.kind === "offer" ? (
      <OfferTagDialog tag={asked.tag} onClose={close} />
    ) : asked.kind === "share" ? (
      <ShareNoteDialog path={asked.note.path} onClose={close} />
    ) : asked.kind === "claim" ? (
      <ClaimFromDialog
        title={t`New claim from this note`}
        suggested={asked.note.title}
        note={t`It starts as a draft and keeps the link to this note.`}
        evidence={async () => asked.note.path}
        onClose={close}
      />
    ) : asked.kind === "rename" ? (
      <RenameNoteDialog
        path={asked.note.path}
        title={asked.note.title}
        uses={asked.note.uses}
        onClose={close}
      />
    ) : (
      <DeleteNoteDialog
        title={asked.note.title}
        file={asked.note.remove === undefined}
        onClose={() => setAsked((now) => (now === asked ? undefined : now))}
        remove={async (how) => {
          try {
            await (asked.note.remove?.() ??
              bridge.request("notes.delete", { path: asked.note.path, ...how }));
            onDeleted?.(asked.note.path);
          } catch (error) {
            // Something began to use it since the list was read.
            const { uses } = refusalOf(error);
            if (uses === undefined) throw error;
            setAsked({ kind: "in-use", note: asked.note, uses });
          }
        }}
      />
    );
  return { rows, rename, remove: (note: NoteSubject) => void remove(note), dialog };
}

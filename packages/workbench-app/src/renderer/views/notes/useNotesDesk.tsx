import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { HREF, mapHref, noteHref } from "../../route";
import { AskDialog, NameDialog } from "../../ui/AskDialog";
import type { MenuRow } from "../../ui/Menu";
import { plainWords } from "../../ui/plain-words.ts";
import { unsavedGuard } from "../../unsaved";
import type { AgentAsk } from "../agent/DockAgent";
import { useCloseAsk } from "../files/useCloseAsk";
import type { MapSession } from "../map/useMapSession";
import { MakeNoteDialog } from "./NoteDialogs";
import type { NotesTab } from "./NotesDock";
import { NoteTags } from "./NoteTags";
import type { NoteEntry } from "./note-list";
import { addTerms, type NoteTag, ownTag, type TagSuggestions } from "./note-tags";
import { useClaims } from "./useClaims";
import { type NoteSubject, useNoteActions } from "./useNoteActions";
import type { NoteSession } from "./useNotes";
import { useTagSuggestions } from "./useTagSuggestions";

type Asked =
  | { readonly kind: "note"; readonly title: string }
  | { readonly kind: "map"; readonly notes: readonly NoteEntry[] }
  | { readonly kind: "tag"; readonly notes: readonly NoteEntry[] };

const subjectOf = (
  { path, title, uses, map, place, tags, insert }: NoteEntry,
  suggestions: TagSuggestions,
): NoteSubject => ({
  path,
  title,
  uses,
  map,
  passage: place?.ref !== undefined && place.page !== undefined,
  onSource: place?.ref !== undefined,
  insert,
  tag: ownTag(tags, suggestions),
});

/** The cards of a new map made from notes: a grid, near a square, with room for a line between two of them. */
export function cardsOf(notes: readonly { readonly path: string }[]) {
  const across = Math.ceil(Math.sqrt(notes.length));
  return notes.map(({ path }, i) => ({
    id: `note-${i + 1}`,
    type: "file" as const,
    file: path,
    x: (i % across) * 320,
    y: Math.floor(i / across) * 200,
    width: 260,
    height: 140,
  }));
}

/**
 * What the pages of Notes and the map have in common: the notes and the maps, the rows of a note, what makes a new one, its
 * dialogs, and the dock's tab. A page draws `dialog` once.
 */
export function useNotesDesk({
  session,
  maps,
}: {
  session: NoteSession;
  maps: MapSession["maps"];
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const suggestions = useTagSuggestions();
  const claims = useClaims(session.answered);
  const [tab, setTab] = useState<NotesTab>("details");
  const [ask, setAsk] = useState<AgentAsk>();
  const [asked, setAsked] = useState<Asked>();
  const [tags, setTags] = useState<readonly NoteTag[]>([]);
  const close = () => setAsked(undefined);
  const { path: open, dirty, save, close: closeNote } = session;

  /** What the person wrote in the open note is on disk before its file is rewritten for another reason. */
  const before = useCallback(
    async (path: string) => {
      if (path === open && dirty) await save();
    },
    [open, dirty, save],
  );
  const actions = useNoteActions((path) => {
    if (path === open) closeNote();
    if (window.location.hash === noteHref(path)) window.location.hash = HREF.notes;
  }, before);

  const newNote = (title = "") => setAsked({ kind: "note", title });
  const newMap = (notes: readonly NoteEntry[] = []) => setAsked({ kind: "map", notes });
  const making: readonly MenuRow[] = [
    { label: t`New note…`, icon: "file-text", keys: "N", run: () => newNote() },
    { label: t`New map…`, icon: "network", run: () => newMap() },
  ];
  const makeMap = async (name: string, notes: readonly NoteEntry[]) => {
    const made = await bridge.request("map.create", {
      name: `${name}.canvas`,
      canvas: { nodes: cardsOf(notes), edges: [] },
    });
    window.location.hash = mapHref(made.path);
  };
  const dialog: ReactNode = (
    <>
      {actions.dialog}
      {asked?.kind === "note" && (
        <MakeNoteDialog
          heading={t`New note`}
          title={asked.title}
          save={async ({ title, text, about }, labels) => {
            const made = await bridge.request("notes.create", {
              title: title.trim(),
              ...(text.trim() === "" ? {} : { text }),
              ...(labels.length === 0 ? {} : { tags: labels }),
              ...(about === undefined ? {} : { about }),
            });
            window.location.hash = noteHref(made.path);
          }}
          onClose={close}
        />
      )}
      {asked?.kind === "map" && (
        <NameDialog
          title={t`New map`}
          label={t`Name`}
          action={t`Make map`}
          placeholder={t`For example, the question it answers`}
          save={(name) => makeMap(name, asked.notes)}
          onClose={close}
        />
      )}
      {asked?.kind === "tag" && (
        <AskDialog
          title={t`Add a tag to ${asked.notes.length} notes`}
          action={t`Add`}
          ready={tags.length > 0}
          act={async () => {
            for (const { path, tags: own } of asked.notes) {
              const held = own.map(plainWords);
              const more = tags
                .map(({ label }) => label)
                .filter((label) => !held.includes(plainWords(label)));
              if (more.length === 0) continue;
              await before(path);
              await bridge.request("notes.tag", { path, tags: [...own, ...more] });
            }
          }}
          onClose={close}
        >
          <NoteTags value={tags} suggestions={suggestions} onChange={(next) => setTags(next)} />
        </AskDialog>
      )}
    </>
  );
  return {
    notes: session.notes,
    maps: maps.data ?? [],
    failure: session.listFailure ?? maps.error,
    suggestions,
    claims,
    tab,
    setTab,
    ask,
    /** Opens the agent with the caret in its box. */
    askAgent: () => {
      setTab("agent");
      setAsk({});
    },
    /** Opens the agent with a question written in its box, for the person to send. */
    askWith: (text: string) => {
      setTab("agent");
      setAsk({ text });
    },
    before,
    rows: (note: NoteEntry, where?: { inMap?: boolean }) =>
      actions.rows(subjectOf(note, suggestions), where),
    rename: (note: NoteEntry) => actions.rename(subjectOf(note, suggestions)),
    remove: (note: NoteEntry) => actions.remove(subjectOf(note, suggestions)),
    newNote,
    newMap,
    tagAll: (notes: readonly NoteEntry[]) => {
      setTags(addTerms([], "", suggestions));
      setAsked({ kind: "tag", notes });
    },
    making,
    dialog,
  };
}
export type NotesDesk = ReturnType<typeof useNotesDesk>;

/**
 * Follows the address to the document it names: another one opens at once, and when the one that is open has text that is not
 * saved, after asking (Save, Don't save, Cancel). Cancelling puts the address back.
 */
export function useFollow({
  kind,
  wanted,
  path,
  dirty,
  open,
  href,
  asking,
}: {
  kind: "note" | "map";
  wanted: string | undefined;
  path: string | undefined;
  dirty: boolean;
  open(path: string): void;
  href(path: string): string;
  asking: { current: boolean };
}): ReactNode {
  const ask = useCloseAsk();
  const { begin, dialog, open: isAsking } = ask;
  asking.current = isAsking;
  useEffect(() => {
    if (wanted === undefined || wanted === path || isAsking) return;
    const documents = unsavedGuard
      .documents()
      .filter((document) => document.kind === kind && document.path === path);
    if (!dirty || documents.length === 0) return open(wanted);
    begin({
      documents,
      proceed: () => open(wanted),
      cancelled: () => {
        if (path !== undefined) window.location.replace(href(path));
      },
    });
  }, [wanted, path, dirty, isAsking, begin, open, href, kind]);
  useEffect(
    () => () => {
      asking.current = false;
    },
    [asking],
  );
  return dialog;
}

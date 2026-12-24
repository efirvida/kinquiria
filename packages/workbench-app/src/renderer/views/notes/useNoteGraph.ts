import { useLingui } from "@lingui/react/macro";
import { useCallback, useMemo, useState } from "react";
import type { GraphLook } from "../../ui/GraphView";
import {
  DETAIL,
  type GroupBy,
  type GroupName,
  groupNotes,
  type Reason,
  reasonsOf,
  type TieKind,
  tieCounts,
  tiesOf,
} from "./note-graph";
import { KIND } from "./note-kind";
import { kindOfNote, type NoteEntry } from "./note-list";
import type { TagSuggestions } from "./note-tags";

/** The graph of the notes shown (ADR-0030 decision 12): their ties, their groups, and what the person chose to see. */
export function useNoteGraph(notes: readonly NoteEntry[], vocabulary: TagSuggestions) {
  const { t, i18n } = useLingui();
  const [by, setBy] = useState<GroupBy>("connections");
  const [detail, setDetail] = useState<number>(DETAIL.start);
  const [look, setLook] = useState<GraphLook>("points");
  const [without, setWithout] = useState<ReadonlySet<TieKind>>(new Set());
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [tag, setTag] = useState<string>();

  const all = useMemo(() => tiesOf(notes, vocabulary), [notes, vocabulary]);
  const ties = useMemo(() => all.filter(({ kind }) => !without.has(kind)), [all, without]);
  const groups = useMemo(
    () => groupNotes(notes, ties, vocabulary, by, detail),
    [notes, ties, vocabulary, by, detail],
  );
  const name = useCallback(
    (group: GroupName): string => {
      switch (group.kind) {
        case "number":
          return t`Group ${group.number}`;
        case "alone":
          return t`No connection`;
        case "label":
          return group.label;
        case "belongs":
          return {
            free: t`Nothing in particular`,
            source: t`A source`,
            cell: t`A notebook cell`,
            file: t`A file`,
            link: t`A web page`,
          }[group.to];
        case "none":
          return { keyword: t`No keyword`, theme: t`No theme`, tag: t`No tag` }[group.by];
      }
    },
    [t],
  );
  const names = useMemo(() => groups.names.map(name), [groups, name]);
  const shown = useMemo(
    () => notes.filter(({ path }) => !hidden.has(groups.groupOf.get(path) ?? -1)),
    [notes, groups, hidden],
  );
  const visible = useMemo(() => {
    const paths = new Set(shown.map(({ path }) => path));
    return ties.filter(({ a, b }) => paths.has(a) && paths.has(b));
  }, [shown, ties]);
  const counts = useMemo(() => tieCounts(visible), [visible]);
  const titles = useMemo(() => new Map(notes.map(({ path, title }) => [path, title])), [notes]);

  const say = useCallback(
    ({ kind, other, shared }: Reason): string => {
      const title = titles.get(other) ?? other;
      const words = new Intl.ListFormat(i18n.locale, { type: "conjunction" }).format(
        shared.map((word) => `‘${word}’`),
      );
      switch (kind) {
        case "link":
          return t`links to “${title}”`;
        case "linked-from":
          return t`is linked from “${title}”`;
        case "vocabulary":
          return shared.length === 1
            ? t`shares the keyword ${words} with “${title}”`
            : t`shares the keywords ${words} with “${title}”`;
        case "free":
          return shared.length === 1
            ? t`shares the tag ${words} with “${title}”`
            : t`shares the tags ${words} with “${title}”`;
        case "anchor":
          return t`is on the same thing as “${title}”`;
      }
    },
    [t, i18n, titles],
  );

  return {
    by,
    setBy: (next: GroupBy) => {
      setBy(next);
      setHidden(new Set());
    },
    detail,
    setDetail: (next: number) => {
      setDetail(next);
      setHidden(new Set());
    },
    look,
    setLook,
    without,
    toggleTies: (kind: TieKind) => {
      const next = new Set(without);
      if (!next.delete(kind)) next.add(kind);
      setWithout(next);
      setHidden(new Set());
    },
    hidden,
    toggleGroup: (group: number) => {
      const next = new Set(hidden);
      if (!next.delete(group)) next.add(group);
      setHidden(next);
    },
    tag,
    toggleTag: (next: string) => setTag((now) => (now === next ? undefined : next)),
    names,
    groupOf: groups.groupOf,
    /** How many notes each group holds, shown or hidden. */
    sizes: names.map((_, i) => [...groups.groupOf.values()].filter((group) => group === i).length),
    shown,
    ties: visible,
    counts,
    alone: shown.filter(({ path }) => !counts.has(path)).length,
    /** Why a note is joined to others, in words. */
    reasons: (path: string) =>
      reasonsOf(path, ties).map((one) => ({ key: one.key, words: say(one) })),
    say,
    under: (note: NoteEntry) =>
      [
        note.place?.label ?? i18n._(KIND[kindOfNote(note)].name),
        note.by === "agent" ? t`by the agent` : undefined,
      ]
        .filter((part) => part !== undefined)
        .join(" · "),
  };
}
export type NoteGraph = ReturnType<typeof useNoteGraph>;

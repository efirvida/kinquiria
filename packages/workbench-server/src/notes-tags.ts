/**
 * The tags of notes against the vocabulary (ADR-0030 decisions 2 to 5): what a person can tag with (the tags the project
 * already uses, the vocabulary it selected and every theme of its libraries); which of them is written by its id; and
 * a free tag offered as a keyword, which a person decides in the review queue. Files only; nothing leaves the machine.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import {
  listKeywordAssertions,
  publicNotesOf,
  recordManualKeyword,
  tagProposals,
  withdrawKeyword,
  workspacePath,
} from "@kinquiria/harness";
import { boundTag, readTagsField, tagKey, tagLabel, tagRef, tagsProblem } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { LibraryScopes } from "./library-scope.js";
import type { Methods } from "./methods.js";

const CAP = 200;
const MAX_NOTE_BYTES = 512 * 1024;
const MAX_FILES = 5000;
const MAX_DEPTH = 4;

type Selection = Methods["keywords.selection.list"]["result"];
type Result = Methods["notes.tagSuggestions"]["result"];
type Kind = "keyword" | "term" | "theme";
interface Item {
  readonly libraryId: string;
  readonly kind: Kind;
  readonly id: string;
}

const PREFIX: Record<Kind, string> = { keyword: "kw", term: "term", theme: "theme" };
const refOf = ({ libraryId, kind, id }: Item) => `${PREFIX[kind]}:${libraryId}/${id}`;
/** What a tag is bound to, taken apart. */
function itemOf(ref: string): Item | undefined {
  const [, prefix, libraryId, id] = /^(kw|term|theme):([^/]+)\/(.+)$/.exec(ref) ?? [];
  const kind = (Object.keys(PREFIX) as Kind[]).find((one) => PREFIX[one] === prefix);
  return kind === undefined || libraryId === undefined || id === undefined
    ? undefined
    : { kind, libraryId, id };
}
/** The same characters, whatever Unicode form and spacing they were typed in. */
const sameText = (a: string, b: string) =>
  a.normalize("NFC").replace(/\s+/g, " ").trim() === b.normalize("NFC").replace(/\s+/g, " ").trim();

export function createNoteTagsService(options: {
  projectDir: string;
  /** The project's selection, as the Keywords view lists it. */
  selection: () => Selection;
  /** The current themes of every library in the project's path, as the Taxonomy view lists them, with the words of what each includes. */
  themes: () => readonly {
    libraryId?: string;
    id: string;
    label: string;
    includes: readonly string[];
  }[];
  /** The review of tags offered as keywords; absent, nothing is offered. */
  review?: {
    readonly scopes: LibraryScopes;
    readonly now: () => Date;
    readonly person: () => string;
    /** The normal forms a library has as keywords. */
    forms(libraryId: string): ReadonlySet<string>;
    /** The accepted terms of a library. */
    terms(libraryId: string): readonly { readonly id: string; readonly label: string }[];
    select(item: Item, selected: boolean): Promise<unknown>;
    /** Gives every note of the project whose tags change the tags `next` returns. */
    retag(next: (tags: readonly string[]) => readonly string[]): Promise<unknown>;
    changed(): void;
  };
}) {
  /** The item of the vocabulary a label is, exactly: a term, then a keyword (which is its normal form), then a theme. */
  function match(label: string): string | undefined {
    const items = options.selection().items.filter((item) => item.resolved);
    const term = items.find((item) => item.kind === "term" && sameText(item.label, label));
    if (term !== undefined) return refOf(term);
    const form = normalizeKeyword(label);
    const keyword = items.find((item) => item.kind === "keyword" && item.id === form);
    if (keyword !== undefined) return refOf(keyword);
    const theme = options.themes().find((one) => sameText(one.label, label));
    return theme?.libraryId === undefined
      ? undefined
      : refOf({ libraryId: theme.libraryId, kind: "theme", id: theme.id });
  }

  /** The words an item has today: a keyword has those of the note. Undefined when the item is no longer there. */
  function wordsOf(ref: string, label: string): string | undefined {
    const item = itemOf(ref);
    const review = options.review;
    if (item === undefined || review === undefined) return undefined;
    if (!review.scopes.all().some(({ id }) => id === item.libraryId)) return undefined;
    if (item.kind === "keyword")
      return review.forms(item.libraryId).has(item.id) ? label : undefined;
    const held =
      item.kind === "term"
        ? review.terms(item.libraryId)
        : options.themes().filter((theme) => theme.libraryId === item.libraryId);
    return held.find(({ id }) => id === item.id)?.label;
  }

  /**
   * The labels a person gave, as a note writes them: one that is exactly an item of the vocabulary by its id, and the rest
   * as they are. A tag the note has keeps what it was bound to, whatever became of the vocabulary since.
   */
  function bind(labels: readonly string[], held: readonly string[] = []): string[] {
    const bound = new Map(
      held.flatMap((tag) => (tagRef(tag) === undefined ? [] : [[tagLabel(tag), tag] as const])),
    );
    return labels.map((raw) => {
      const label = tagLabel(raw);
      const kept = bound.get(label);
      if (kept !== undefined && wordsOf(tagRef(kept) as string, label) !== undefined) return kept;
      const ref = match(label);
      return ref === undefined ? (kept ?? label) : boundTag(ref, label);
    });
  }

  /** Every tag of every note file as it is written, one list per note. */
  async function tagsOfNotes(): Promise<string[][]> {
    const found: string[][] = [];
    let seen = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith(".")) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH) await walk(full, depth + 1);
        } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
          if (++seen > MAX_FILES) return;
          if ((await stat(full)).size > MAX_NOTE_BYTES) continue;
          const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(await readFile(full, "utf8"));
          const tags = head === null ? [] : readTagsField(head[1] ?? "");
          if (tags.length > 0) found.push(tags);
        }
      }
    };
    await walk(workspacePath(options.projectDir, layoutRelative("notes")), 0);
    for (const { reference } of publicNotesOf(
      options.projectDir,
      options.review?.scopes.all() ?? [],
      "this project",
    ))
      if (reference.tags !== undefined && reference.tags.length > 0)
        found.push([...reference.tags]);
    return found;
  }

  const byCountThenLabel = (
    a: { label: string; count: number },
    b: { label: string; count: number },
  ) => b.count - a.count || a.label.localeCompare(b.label);

  async function suggestions(): Promise<Result> {
    const counts = new Map<string, { label: string; count: number }>();
    const bound = new Map<string, Result["bound"][number]>();
    for (const tags of await tagsOfNotes()) {
      for (const tag of tags) {
        const label = tagLabel(tag);
        const ref = tagRef(tag);
        if (ref !== undefined && !bound.has(label)) {
          const now = wordsOf(ref, label);
          bound.set(label, {
            label,
            state: now === undefined ? "gone" : sameText(now, label) ? "kept" : "renamed",
            ...(now === undefined || sameText(now, label) ? {} : { now }),
          });
        }
        const key = tagKey(label);
        const entry = counts.get(key);
        if (entry === undefined) counts.set(key, { label, count: 1 });
        else entry.count += 1;
      }
    }
    const { items } = options.selection();
    const keywords = new Map<string, Result["keywords"][number]>();
    for (const item of items) {
      if (!item.resolved || item.label.trim() === "") continue;
      if (item.kind === "theme") continue;
      const key = tagKey(item.label);
      if (!keywords.has(key))
        keywords.set(key, {
          label: item.label,
          count: counts.get(key)?.count ?? 0,
          exact: item.kind === "term",
        });
    }
    const themes = new Map<string, { id: string; label: string; includes: Set<string> }>();
    for (const theme of options.themes()) {
      const key = tagKey(theme.label);
      if (theme.label.trim() === "" || key === "") continue;
      const held = themes.get(key) ?? { id: theme.id, label: theme.label, includes: new Set() };
      for (const word of theme.includes) held.includes.add(word);
      themes.set(key, held);
    }
    return {
      used: [...counts.values()].sort(byCountThenLabel).slice(0, CAP),
      keywords: [...keywords.values()].sort(byCountThenLabel).slice(0, CAP),
      themes: [...themes.values()]
        .sort((a, b) => a.label.localeCompare(b.label))
        .slice(0, CAP)
        .map((theme) => ({ ...theme, includes: [...theme.includes].slice(0, CAP) })),
      bound: [...bound.values()],
    };
  }

  const reviewed = () => {
    if (options.review === undefined) throw new Error("the review queue is not ready");
    return options.review;
  };
  /** Binds the free tags of the project's notes that are this keyword; `on: false` makes them free again. */
  const tie = (item: Item, on: boolean) =>
    reviewed().retag((tags) =>
      tags.map((tag) =>
        on
          ? tagRef(tag) === undefined && normalizeKeyword(tag) === item.id
            ? boundTag(refOf(item), tag)
            : tag
          : tagRef(tag) === refOf(item)
            ? tagLabel(tag)
            : tag,
      ),
    );

  /** Offers a free tag to the review queue. One the vocabulary has already is only added to the project's. */
  async function offer(raw: string): Promise<Methods["notes.tags.offer"]["result"]> {
    const label = raw.replace(/\s+/g, " ").trim();
    const problem = tagsProblem([label]);
    const form = normalizeKeyword(label);
    if (form === "" || problem !== undefined)
      throw new InvalidParams(`params.label: ${problem ?? "the tag has no letters or digits"}`);
    const { scopes, now, person, forms, terms, select, changed } = reviewed();
    for (const { id: libraryId } of scopes.all()) {
      const term = terms(libraryId).find((one) => sameText(one.label, label));
      if (term !== undefined) {
        const item: Item = { libraryId, kind: "term", id: term.id };
        await select(item, true);
        await reviewed().retag((tags) =>
          tags.map((tag) => (sameText(tag, label) ? boundTag(refOf(item), tag) : tag)),
        );
        changed();
        return { state: "added" };
      }
      if (forms(libraryId).has(form)) {
        const item: Item = { libraryId, kind: "keyword", id: form };
        await select(item, true);
        await tie(item, true);
        changed();
        return { state: "added" };
      }
    }
    const scope = scopes.write();
    tagProposals(scope.root).offer({ label, by: person(), ts: now().toISOString() });
    changed();
    return { state: "waiting" };
  }

  async function offered(): Promise<Methods["notes.tags.list"]["result"]> {
    const counts = new Map<string, number>();
    for (const tags of await tagsOfNotes())
      for (const form of new Set(tags.map((tag) => normalizeKeyword(tagLabel(tag)))))
        counts.set(form, (counts.get(form) ?? 0) + 1);
    return {
      proposals: reviewed()
        .scopes.all()
        .flatMap(({ id: libraryId, root }) =>
          tagProposals(root)
            .list()
            .map(({ id, label, form, ts, state, decidedBy, decidedTs }) => ({
              id,
              libraryId,
              label,
              normalForm: form,
              notes: counts.get(form) ?? 0,
              ts,
              state,
              ...(decidedBy === undefined ? {} : { decidedBy }),
              ...(decidedTs === undefined ? {} : { decidedTs }),
            })),
        ),
    };
  }

  /** Accepting writes the keyword in the library, selects it for the project and ties the notes that have the tag to it. */
  async function decide(params: Methods["notes.tags.decide"]["params"]) {
    const { scopes, now, person, forms, select, changed } = reviewed();
    const scope = scopes.write(params.libraryId);
    const held = tagProposals(scope.root)
      .list()
      .find((one) => one.id === params.id);
    if (held === undefined) throw new MethodError("not_found", "no such suggestion");
    if (held.state !== "pending") throw new MethodError("rejected", "it was decided already");
    const by = person();
    const ts = now().toISOString();
    if (params.decision === "accept") {
      const item: Item = { libraryId: scope.id, kind: "keyword", id: held.form };
      if (!forms(scope.id).has(held.form))
        await recordManualKeyword(scope.root, { label: held.label, refs: [], by, ts });
      await select(item, true);
      await tie(item, true);
    }
    tagProposals(scope.root).decide(
      held.id,
      params.decision === "accept" ? "accepted" : "rejected",
      by,
      ts,
    );
    changed();
    return {};
  }

  /** Undoes the decision: it waits again, and the keyword that accepting wrote goes, unless a reference has it by now. */
  async function reopen(params: Methods["notes.tags.reopen"]["params"]) {
    const { scopes, now, person, select, changed } = reviewed();
    const scope = scopes.write(params.libraryId);
    const log = tagProposals(scope.root);
    const held = log.list().find((one) => one.id === params.id);
    if (held === undefined) throw new MethodError("not_found", "no such suggestion");
    const by = person();
    const ts = now().toISOString();
    log.reopen(held.id, by, ts);
    const written = listKeywordAssertions(scope.root).find(
      (one) => one.form === held.form && one.origin === "manual" && one.ts === held.decidedTs,
    );
    if (held.state === "accepted" && written !== undefined) {
      const item: Item = { libraryId: scope.id, kind: "keyword", id: held.form };
      await tie(item, false);
      await select(item, false);
      await withdrawKeyword(scope.root, { form: held.form, by, ts, origin: "manual" });
    }
    changed();
    return {};
  }

  return {
    bind,
    suggestions: () => domainAsync(suggestions),
    offer: (params: Methods["notes.tags.offer"]["params"]) =>
      domainAsync(() => offer(params.label)),
    offered: () => domainAsync(offered),
    decide: (params: Methods["notes.tags.decide"]["params"]) => domainAsync(() => decide(params)),
    reopen: (params: Methods["notes.tags.reopen"]["params"]) => domainAsync(() => reopen(params)),
  };
}

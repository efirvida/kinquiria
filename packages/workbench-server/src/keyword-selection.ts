/**
 * The project's keywords (ADR-0038 decisions 4 and 5): what the project selected, plus what it cites.
 *
 * The selection is an append-only log in the project. What is cited is derived from the project's files
 * by the index of ADR-0039 and never stored as a selection. The keywords added before the selection
 * existed (`keywords.project.add`, `keywords/base.json`) are read as selected keyword items of the library
 * that has them: nothing is migrated or rewritten, and a person's removal outranks them.
 */
import {
  type CitationScanner,
  changeSelection,
  currentThemes,
  type InProject,
  listConcepts,
  listProjectKeywords,
  listSelection,
  openProjectMembership,
  type ProjectMembership,
  type SelectionKind,
  type SelectionRef,
  selectionKey,
  touchedSelection,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync, refusal } from "./errors.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

/** Which libraries an older project keyword belongs to: those it came from, else every library that has it. */
function olderKeywords(workspace: string) {
  const byForm = new Map<
    string,
    { libraries: Set<string> | "any"; label: string; addedBy: "person" | "agent"; ts: string }
  >();
  const unusable: string[] = [];
  for (const entry of listProjectKeywords(workspace)) {
    const form = normalizeKeyword(entry.label);
    if (form === "") {
      unusable.push(entry.label);
      continue;
    }
    const origins = entry.from.map((origin) => origin.library);
    const named = origins.filter((library): library is string => library !== undefined);
    const known = byForm.get(form);
    const libraries: Set<string> | "any" =
      named.length === 0 || named.length < origins.length || origins.length === 0
        ? "any"
        : new Set(named);
    if (known === undefined) {
      byForm.set(form, { libraries, label: entry.label, addedBy: entry.addedBy, ts: entry.ts });
    } else if (known.libraries !== "any") {
      known.libraries = libraries === "any" ? "any" : new Set([...known.libraries, ...libraries]);
    }
  }
  return {
    unusable,
    holds: (libraryId: string, form: string) => {
      const found = byForm.get(form);
      return found !== undefined && (found.libraries === "any" || found.libraries.has(libraryId));
    },
    entries: byForm,
  };
}

/** One request's view of what the project selected and cites; closes the index files it opened. */
export interface ServerMembership {
  keyword(libraryId: string, form: string): InProject;
  term(libraryId: string, id: string): InProject;
  theme(libraryId: string, id: string): InProject;
  close(): void;
}

export function createMembership(options: {
  workspace: string;
  scopes: LibraryScopes;
  scanners?: readonly CitationScanner[];
}) {
  const open = (extraSelected: readonly SelectionRef[] = []) => {
    const membership = openProjectMembership({
      workspace: options.workspace,
      libraries: options.scopes.all().map(({ id, root }) => ({ id, root })),
      ...(options.scanners === undefined ? {} : { scanners: options.scanners }),
      extraSelected,
    });
    const older = olderKeywords(options.workspace);
    const touched = touchedSelection(options.workspace);
    const server: ServerMembership & { harness: ProjectMembership } = {
      harness: membership,
      keyword(libraryId, form) {
        const found = membership.keyword(libraryId, form);
        if (found.selected) return found;
        const key = selectionKey({ libraryId, kind: "keyword", id: form });
        return older.holds(libraryId, form) && !touched.has(key)
          ? { ...found, selected: true }
          : found;
      },
      term: membership.term,
      theme: membership.theme,
      close: () => membership.close(),
    };
    return server;
  };
  return { open };
}

export function createKeywordSelectionService(options: {
  workspace: string;
  scopes: LibraryScopes;
  now: () => Date;
  /** The normal forms the sources of a library carry (and the keywords written in it). */
  forms: (libraryId: string) => ReadonlySet<string>;
  scanners?: readonly CitationScanner[];
  changed: () => void;
}) {
  const factory = createMembership(options);

  const labelOf = (scope: LibraryScope) => {
    const terms = new Map(listConcepts(scope.root).map((c) => [c.id, c.preferredLabel]));
    const themes = new Map(currentThemes(scope.root).map((t) => [t.id, t.label]));
    return (kind: SelectionKind, id: string): { label: string; resolved: boolean } => {
      if (kind === "term") return { label: terms.get(id) ?? id, resolved: terms.has(id) };
      if (kind === "theme") return { label: themes.get(id) ?? id, resolved: themes.has(id) };
      return { label: id, resolved: options.forms(scope.id).has(id) };
    };
  };

  /** The older project keywords as selected items of the libraries that have them. */
  function olderItems() {
    const older = olderKeywords(options.workspace);
    const touched = touchedSelection(options.workspace);
    const items: (SelectionRef & { addedBy: "person" | "agent"; ts: string })[] = [];
    const used = new Set<string>();
    for (const scope of options.scopes.all()) {
      const forms = options.forms(scope.id);
      for (const [form, entry] of older.entries) {
        if (!forms.has(form) || !older.holds(scope.id, form)) continue;
        used.add(form);
        const ref = { libraryId: scope.id, kind: "keyword", id: form } as const;
        if (touched.has(selectionKey(ref))) continue;
        items.push({ ...ref, addedBy: entry.addedBy, ts: entry.ts });
      }
    }
    const unresolved = [...older.entries]
      .filter(([form]) => !used.has(form))
      .map(([, entry]) => entry.label)
      .concat(older.unusable);
    return { items, unresolved };
  }

  function checked(items: readonly SelectionRef[]): LibraryScope[] {
    return items.map((item) => {
      const scope = options.scopes.read(item.libraryId);
      const { resolved } = labelOf(scope)(item.kind, item.id);
      if (!resolved) {
        const values = { libraryId: scope.id, id: item.id };
        throw item.kind === "keyword"
          ? refusal("unknown_item", `library {libraryId} has no keyword "{id}"`, values)
          : item.kind === "term"
            ? refusal("unknown_item", `library {libraryId} has no term "{id}"`, values)
            : refusal("unknown_item", `library {libraryId} has no theme "{id}"`, values);
      }
      return scope;
    });
  }

  return {
    membership: factory.open,

    list: (params: Methods["keywords.selection.list"]["params"]) =>
      domain((): Methods["keywords.selection.list"]["result"] => {
        const scopes =
          params.libraryId === undefined
            ? options.scopes.all()
            : [options.scopes.read(params.libraryId)];
        const labels = new Map(scopes.map((scope) => [scope.id, labelOf(scope)]));
        const older = olderItems();
        const inScope = (libraryId: string) => labels.has(libraryId);
        const legacy = older.items.filter((item) => inScope(item.libraryId));
        const membership = factory.open(older.items);
        try {
          const chosen = [
            ...listSelection(options.workspace).map((item) => ({ ...item, legacy: false })),
            ...legacy.map((item) => ({ ...item, legacy: true })),
          ].filter((item) => inScope(item.libraryId));
          const selectedKeys = new Set(chosen.map(selectionKey));
          const view = (kind: SelectionKind, libraryId: string, id: string) =>
            kind === "keyword"
              ? membership.keyword(libraryId, id)
              : kind === "term"
                ? membership.term(libraryId, id)
                : membership.theme(libraryId, id);
          return {
            items: chosen.map((item) => ({
              libraryId: item.libraryId,
              kind: item.kind,
              id: item.id,
              ...(labels.get(item.libraryId)?.(item.kind, item.id) ?? {
                label: item.id,
                resolved: false,
              }),
              addedBy: item.addedBy,
              ts: item.ts,
              legacy: item.legacy,
              inProject: view(item.kind, item.libraryId, item.id),
            })),
            cited: membership.harness
              .citedItems()
              .filter((item) => inScope(item.libraryId) && !selectedKeys.has(selectionKey(item)))
              .map((item) => ({
                libraryId: item.libraryId,
                kind: item.kind,
                id: item.id,
                label: labels.get(item.libraryId)?.(item.kind, item.id).label ?? item.id,
                cited: item.cited,
              })),
            counts: (() => {
              const c = membership.harness.counts(params.libraryId);
              return { keywords: c.keyword, terms: c.term, themes: c.theme };
            })(),
            legacy: { unresolved: older.unresolved },
          };
        } finally {
          membership.close();
        }
      }),

    add: (params: Methods["keywords.selection.add"]["params"]) =>
      domainAsync(async () => {
        checked(params.items);
        const { changed, unchanged } = await changeSelection(
          options.workspace,
          params.items.map((ref) => ({ op: "add" as const, ref })),
          "person",
          options.now().toISOString(),
          new Set(olderItems().items.map(selectionKey)),
        );
        if (changed.length > 0) options.changed();
        return { added: changed.length, existing: unchanged.length };
      }),

    remove: (params: Methods["keywords.selection.remove"]["params"]) =>
      domainAsync(async () => {
        for (const item of params.items) options.scopes.read(item.libraryId);
        const { changed, unchanged } = await changeSelection(
          options.workspace,
          params.items.map((ref) => ({ op: "remove" as const, ref })),
          "person",
          options.now().toISOString(),
          new Set(olderItems().items.map(selectionKey)),
        );
        if (changed.length > 0) options.changed();
        const membership = factory.open();
        try {
          const stillInProject = changed.flatMap((ref) => {
            const scope = options.scopes.read(ref.libraryId);
            const cited = (
              ref.kind === "keyword"
                ? membership.keyword(ref.libraryId, ref.id)
                : ref.kind === "term"
                  ? membership.term(ref.libraryId, ref.id)
                  : membership.theme(ref.libraryId, ref.id)
            ).cited;
            return cited.length === 0
              ? []
              : [{ ...ref, label: labelOf(scope)(ref.kind, ref.id).label, cited }];
          });
          return { removed: changed.length, missing: unchanged.length, stillInProject };
        } finally {
          membership.close();
        }
      }),
  };
}

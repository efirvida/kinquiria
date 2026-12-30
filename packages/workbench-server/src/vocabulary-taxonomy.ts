/** A library's taxonomy over the protocol (ADR-0011, ADR-0013 decision 9, ADR-0038): a person approves, a rule only proposes. */
import { personActorId } from "@kinquiria/core/person";
import {
  type AssignerSource,
  addAssignment,
  assignFromConcepts,
  confirmAssignment,
  decideThemeProposal,
  deleteTheme,
  groupTaxonomyHistory,
  listConcepts,
  listThemeProposals,
  moveTheme,
  overrideAssignment,
  previewDeleteTheme,
  readTaxonomy,
  recordAssignments,
  recordTaxonomyRun,
  saveTheme,
  summarise,
  TaxonomyError,
  type ThemeSnapshot,
  taxonomyHistory,
  undoTaxonomyChanges,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import type { ServerMembership } from "./keyword-selection.js";
import type { KeywordRows } from "./library-keywords.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const PROCEDURE = "procedure:concept-rules";

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** The id of a new theme, made of its name; a name with no Latin letters gives a number. */
function newThemeId(
  themes: readonly { readonly id: string }[],
  label: string,
  parentId: string | undefined,
): string {
  const base = `${parentId === undefined ? "" : `${parentId}.`}${slug(label) || "theme"}`;
  let id = base;
  for (let n = 2; themes.some((theme) => theme.id === id); n++) id = `${base}-${n}`;
  return id;
}

/** Refusals the client acts on keep their code; the rest go through `domain`. */
function typed<T>(work: () => Promise<T>): Promise<T> {
  return domainAsync(async () => {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof TaxonomyError)) throw error;
      throw new MethodError(
        error.code === "theme_not_found" ? "not_found" : error.code,
        error.message,
      );
    }
  });
}

export function createVocabularyTaxonomyService(options: {
  scopes: LibraryScopes;
  now: () => Date;
  /** The rows of one library with their keywords; the same port the Keywords view reads. */
  rows: KeywordRows;
  changed: () => void;
  /** A theme proposal was accepted by a save. */
  proposalsChanged?: () => void;
  /** What the project selected and cites (ADR-0038 decision 5); absent, themes carry no `inProject`. */
  membership?: () => ServerMembership;
  /** Who is deciding; a recorded claim, not an authentication. */
}) {
  const ts = () => options.now().toISOString();

  function collect(scope: LibraryScope) {
    const rows: {
      ref: string;
      title: string;
      year?: number;
      firstAuthor?: string;
      forms: string[];
    }[] = [];
    for (const row of options.rows(scope.id))
      rows.push({
        ref: row.qualifiedRef,
        title: row.title,
        ...(row.year === undefined ? {} : { year: row.year }),
        ...(row.firstAuthor === undefined ? {} : { firstAuthor: row.firstAuthor }),
        forms: [...new Set(row.keywords.map(normalizeKeyword).filter((f) => f !== ""))],
      });
    return rows;
  }

  function formsOf(
    entries: readonly string[],
    concepts: ReturnType<typeof listConcepts>,
    rows: readonly { forms: string[] }[],
  ) {
    return entries.map((entry) => {
      const concept =
        concepts.find((c) => c.id === entry) ?? concepts.find((c) => c.forms.includes(entry));
      const wanted = new Set(concept === undefined ? [entry] : concept.forms);
      return {
        entry,
        kind: concept === undefined ? ("keyword" as const) : ("concept" as const),
        label: concept?.preferredLabel ?? entry,
        sources: rows.filter((row) => row.forms.some((f) => wanted.has(f))).length,
      };
    });
  }

  function get(
    scope: LibraryScope,
    params: { themeId?: string },
  ): Methods["taxonomy.get"]["result"] {
    const state = readTaxonomy(scope.root);
    // What the project cites is read from its manuscripts: with no theme there is nothing to ask of it.
    const membership = state.themes.length === 0 ? undefined : options.membership?.();
    try {
      return getWith(scope, params, state, membership);
    } finally {
      membership?.close();
    }
  }

  /** The log as entries: a person's decisions on sources are joined (60 seconds, same person, same theme) and worded with titles. */
  const entriesOf = (
    scope: LibraryScope,
    state: ReturnType<typeof readTaxonomy>,
    themeId: string | undefined,
  ) => {
    const history = taxonomyHistory(state, themeId);
    const titles = history.some((c) => c.ref !== undefined)
      ? new Map(collect(scope).map((row) => [row.ref, row.title]))
      : new Map<string, string>();
    const label = (id: string | undefined) =>
      state.themes.find((t) => t.id === id)?.label ?? id ?? "";
    return groupTaxonomyHistory(history).map(({ change, members }) => {
      if (change.ref === undefined) return changeOf(change);
      const n = members.length;
      const title = titles.get(change.ref) ?? change.ref;
      const what =
        change.kind === "taxonomy.assign.added"
          ? `Added ${n === 1 ? title : `${n} sources`} by hand`
          : change.kind === "taxonomy.assign.confirmed"
            ? `Confirmed ${n === 1 ? title : `${n} proposals`}`
            : `Moved ${n === 1 ? title : `${n} sources`} ${
                change.fromThemeId === undefined ? "to" : `from ${label(change.fromThemeId)} to`
              } ${label(change.themeId)}`;
      return {
        kind: change.kind,
        themeId: change.themeId,
        what,
        by: change.by,
        ts: change.ts,
        count: n,
        ...(n === 1 ? { title } : {}),
        sourceRefs: members.flatMap((m) => (m.ref === undefined ? [] : [m.ref])),
        ...(change.fromThemeId === undefined ? {} : { fromThemeId: change.fromThemeId }),
      };
    });
  };
  const changeOf = (change: ReturnType<typeof taxonomyHistory>[number]) => ({
    kind: change.kind,
    themeId: change.themeId,
    what: change.what,
    by: change.by,
    ts: change.ts,
    ...(change.note === undefined ? {} : { note: change.note }),
    ...(change.before === undefined ? {} : { before: snapshotOf(change.before) }),
    ...(change.after === undefined ? {} : { after: snapshotOf(change.after) }),
  });
  const snapshotOf = (theme: ThemeSnapshot) => ({
    id: theme.id,
    label: theme.label,
    ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
    definition: theme.definition,
    includes: [...theme.includes],
    excludes: [...theme.excludes],
  });

  function getWith(
    scope: LibraryScope,
    params: { themeId?: string },
    state: ReturnType<typeof readTaxonomy>,
    membership: ServerMembership | undefined,
  ): Methods["taxonomy.get"]["result"] {
    const history = entriesOf(scope, state, params.themeId);
    if (params.themeId !== undefined && history.length === 0)
      throw refusal("not_found", "theme {theme} does not exist", { theme: params.themeId });
    const rows = collect(scope);
    const concepts = listConcepts(scope.root);
    const { perTheme, ...summary } = summarise(
      state,
      rows.map((row) => row.ref),
    );
    return {
      libraryId: scope.id,
      themes: state.themes.map((theme) => ({
        id: theme.id,
        label: theme.label,
        ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
        ...(membership === undefined ? {} : { inProject: membership.theme(scope.id, theme.id) }),
        definition: theme.definition,
        includes: [...theme.includes],
        excludes: [...theme.excludes],
        includeForms: formsOf(theme.includes, concepts, rows),
        excludeForms: formsOf(theme.excludes, concepts, rows),
        reserved: theme.reserved,
        counts: perTheme[theme.id] ?? { confirmed: 0, proposed: 0 },
      })),
      summary,
      history,
    };
  }

  /** Suggests the references that have a keyword of each theme, and says how many are new. */
  async function look(scope: LibraryScope): Promise<{
    examined: number;
    proposed: number;
    fresh: number;
  }> {
    const state = readTaxonomy(scope.root);
    if (state.themes.length === 0) return { examined: 0, proposed: 0, fresh: 0 };
    const rows = collect(scope);
    const sources: AssignerSource[] = rows.map((row) => ({ ref: row.ref, forms: row.forms }));
    const { recorded } = await recordAssignments(scope.root, {
      assignments: assignFromConcepts(sources, state, listConcepts(scope.root)),
      by: PROCEDURE,
      ts: ts(),
    });
    const examined = new Set(state.examined);
    const fresh = rows.filter((row) => !examined.has(row.ref)).map((row) => row.ref);
    if (fresh.length > 0)
      await recordTaxonomyRun(scope.root, { examined: fresh, by: PROCEDURE, ts: ts() });
    return { examined: rows.length, proposed: recorded, fresh: fresh.length };
  }

  return {
    get: (params: { libraryId?: string; themeId?: string }) =>
      domain(() => get(options.scopes.read(params.libraryId), params)),

    saveTheme: (params: Methods["taxonomy.theme.save"]["params"]) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const proposalId = params.proposalId;
        if (
          proposalId !== undefined &&
          !listThemeProposals(scope.root).some((p) => p.id === proposalId && p.state === "pending")
        )
          throw refusal("not_found", "No pending theme proposal {proposalId}.", { proposalId });
        const state = readTaxonomy(scope.root);
        const existing = state.themes;
        const given = params.theme.id;
        if (given !== undefined && !existing.some((t) => t.id === given))
          throw refusal("not_found", "theme {theme} does not exist", { theme: given });
        let id = given;
        if (id === undefined) {
          if (slug(params.theme.label) === "")
            throw new Error("label: a theme needs a name that can make an id");
          id = newThemeId(existing, params.theme.label, params.theme.parentId);
        }
        const outcome = await saveTheme(scope.root, {
          theme: {
            id,
            label: params.theme.label,
            ...(params.theme.parentId === undefined ? {} : { parentId: params.theme.parentId }),
            definition: params.theme.definition,
            includes: params.theme.includes ?? [],
            excludes: params.theme.excludes ?? [],
          },
          ...(params.note === undefined ? {} : { note: params.note }),
          approvedBy: personActorId(),
          ts: ts(),
        });
        // The theme is saved first: a save that fails leaves the proposal pending and writes nothing.
        if (proposalId !== undefined) {
          decideThemeProposal(scope.root, {
            id: proposalId,
            decision: "accepted",
            themeId: id,
            by: personActorId(),
            ts: ts(),
          });
          options.proposalsChanged?.();
        }
        // Its page is what the person sees next: it has its references already.
        await look(scope);
        options.changed();
        return { themeId: id, created: outcome.created };
      }),

    moveTheme: (params: Methods["taxonomy.theme.move"]["params"]) =>
      typed(async () => {
        const scope = options.scopes.write(params.libraryId);
        const { libraryId: _library, ...rest } = params;
        await moveTheme(scope.root, { ...rest, approvedBy: personActorId(), ts: ts() });
        options.changed();
        return {};
      }),

    previewDelete: (params: Methods["taxonomy.theme.delete.preview"]["params"]) =>
      typed(async () => {
        const scope = options.scopes.read(params.libraryId);
        const { libraryId: _library, ...rest } = params;
        return { themeId: params.themeId, ...previewDeleteTheme(scope.root, rest) };
      }),

    deleteTheme: (params: Methods["taxonomy.theme.delete"]["params"]) =>
      typed(async () => {
        const scope = options.scopes.write(params.libraryId);
        const { libraryId: _library, ...rest } = params;
        const counts = await deleteTheme(scope.root, {
          ...rest,
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.changed();
        return { themeId: params.themeId, ...counts };
      }),

    undo: (params: Methods["taxonomy.undo"]["params"]) =>
      typed(async () => {
        const scope = options.scopes.write(params.libraryId);
        await undoTaxonomyChanges(scope.root, {
          count: params.changes,
          by: personActorId(),
          ts: ts(),
        });
        options.changed();
        return {};
      }),

    run: (params: { libraryId?: string }) =>
      domainAsync(async () => {
        const { proposed, fresh, ...looked } = await look(options.scopes.write(params.libraryId));
        if (proposed > 0 || fresh > 0) options.changed();
        return { proposed, ...looked };
      }),

    confirm: (params: { libraryId?: string; sourceRef: string; themeId: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await confirmAssignment(scope.root, {
          ref: params.sourceRef,
          themeId: params.themeId,
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.changed();
        return {};
      }),

    /**
     * A reference goes under a theme for each of these paths ("Thesis", "Chapter 2"), which the person had in another program: a
     * theme of that name in that place, made when there is none. Nothing in a library that cannot be changed.
     */
    file: (libraryId: string, ref: string, paths: readonly (readonly string[])[]) =>
      domainAsync(async () => {
        const scope = options.scopes.write(libraryId);
        const by = { approvedBy: personActorId(), ts: ts() };
        for (const path of paths) {
          let parentId: string | undefined;
          for (const [at, label] of path.entries()) {
            const { themes } = readTaxonomy(scope.root);
            const there = themes.find(
              (theme) =>
                theme.parentId === parentId && theme.label.toLowerCase() === label.toLowerCase(),
            );
            if (there !== undefined) {
              parentId = there.id;
              continue;
            }
            const id = newThemeId(themes, label, parentId);
            await saveTheme(scope.root, {
              theme: {
                id,
                label,
                ...(parentId === undefined ? {} : { parentId }),
                definition: path.slice(0, at + 1).join(" › "),
                includes: [],
                excludes: [],
              },
              ...by,
            });
            parentId = id;
          }
          if (parentId !== undefined)
            await addAssignment(scope.root, { ref, themeId: parentId, ...by });
        }
        options.changed();
      }),

    add: (params: { libraryId?: string; ref: string; themeId: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        if (!readTaxonomy(scope.root).themes.some((t) => t.id === params.themeId))
          throw refusal("not_found", "theme {theme} does not exist", { theme: params.themeId });
        if (!collect(scope).some((row) => row.ref === params.ref))
          throw refusal("not_found", "source {ref} is not in library {library}", {
            ref: params.ref,
            library: scope.id,
          });
        const outcome = await addAssignment(scope.root, {
          ref: params.ref,
          themeId: params.themeId,
          approvedBy: personActorId(),
          ts: ts(),
        });
        if (outcome.added) options.changed();
        return outcome;
      }),

    override: (params: {
      libraryId?: string;
      sourceRef: string;
      themeId: string;
      fromThemeId?: string;
    }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await overrideAssignment(scope.root, {
          ref: params.sourceRef,
          themeId: params.themeId,
          ...(params.fromThemeId === undefined ? {} : { fromThemeId: params.fromThemeId }),
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.changed();
        return {};
      }),

    reference: ({ ref }: { ref: string }) =>
      domain((): Methods["taxonomy.reference"]["result"] => {
        const { root } = options.scopes.read(ref.slice(0, ref.lastIndexOf(":")));
        const { themes, assignments } = readTaxonomy(root);
        const states = new Map(
          assignments.filter((one) => one.ref === ref).map((one) => [one.themeId, one.state]),
        );
        const real = themes.filter((theme) => !theme.reserved);
        return {
          themes: real.flatMap(({ id, label }) => {
            const state = states.get(id);
            return state === undefined ? [] : [{ id, label, state }];
          }),
          others: real.flatMap(({ id, label }) =>
            states.get(id) === "confirmed" ? [] : [{ id, label }],
          ),
        };
      }),

    assignments: (params: { libraryId?: string; themeId: string }) =>
      domain((): Methods["taxonomy.theme.assignments"]["result"] => {
        const scope = options.scopes.read(params.libraryId);
        const state = readTaxonomy(scope.root);
        if (!state.themes.some((t) => t.id === params.themeId))
          throw refusal("not_found", "theme {theme} does not exist", { theme: params.themeId });
        const rows = new Map(collect(scope).map((row) => [row.ref, row]));
        const own = state.assignments.filter(
          (a) => a.themeId === params.themeId && rows.has(a.ref),
        );
        const concepts = listConcepts(scope.root);
        const theme = state.themes.find((t) => t.id === params.themeId);
        const included = (theme?.includes ?? []).map((entry) => {
          const concept =
            concepts.find((c) => c.id === entry) ?? concepts.find((c) => c.forms.includes(entry));
          return {
            label: concept?.preferredLabel ?? entry,
            forms: new Set(concept?.forms ?? [entry]),
          };
        });
        const count = (name: string) => own.filter((a) => a.state === name).length;
        return {
          themeId: params.themeId,
          assignments: own.map((a) => {
            const row = rows.get(a.ref);
            const matches = included.find((item) =>
              row?.forms.some((f) => item.forms.has(f)),
            )?.label;
            return {
              sourceRef: a.ref,
              title: row?.title ?? a.ref,
              ...(row?.year === undefined ? {} : { year: row.year }),
              ...(row?.firstAuthor === undefined ? {} : { firstAuthor: row.firstAuthor }),
              ...(matches === undefined ? {} : { matches }),
              state: a.state,
              origin: a.origin,
              by: a.by,
              ts: a.ts,
            };
          }),
          counts: { confirmed: count("confirmed"), proposed: count("proposed") },
          history: entriesOf(scope, state, params.themeId),
        };
      }),
  };
}

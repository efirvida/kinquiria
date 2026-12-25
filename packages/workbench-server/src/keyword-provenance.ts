/**
 * Keywords counted per origin, and manual keywords (ADR-0011 decision 4, ADR-0030 decision 10).
 *
 * `extracted` is what a source's own metadata declares and is never rewritten. `inferred` and
 * `manual` come from the library's append-only assertion file (ADR-0038). A document counts once per origin.
 */
import { userInfo } from "node:os";
import {
  type KeywordAssertion,
  listConcepts,
  listKeywordAssertions,
  recordManualKeyword,
  type VocabularyConcept,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync, refusal } from "./errors.js";
import type { ExistingKeyword } from "./keyword-provenance-methods.js";
import type { ServerMembership } from "./keyword-selection.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
const MAX_SOURCES = 50_000;

type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];
type Origin = "extracted" | "inferred" | "manual";
type Provenance = Methods["keywords.provenance"]["result"]["keywords"][number];

interface Entry {
  readonly docs: Record<Origin, Set<string>>;
  readonly forms: Map<string, Record<Origin, Set<string>>>;
  readonly assertions: KeywordAssertion[];
}
const origins = (): Record<Origin, Set<string>> => ({
  extracted: new Set(),
  inferred: new Set(),
  manual: new Set(),
});
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function createKeywordProvenanceService(options: {
  scopes: LibraryScopes;
  now: () => Date;
  sources: Sources;
  changed: () => void;
  /** What the project selected and cites (ADR-0038 decision 5); absent, rows carry no `inProject`. */
  membership?: () => ServerMembership;
  /** Who is writing; a recorded claim, not an authentication. */
  person?: string;
}) {
  const person = options.person ?? `human:${userInfo().username}`;

  function scan(scope: LibraryScope): {
    entries: Map<string, Entry>;
    refs: Set<string>;
    titles: Map<string, string>;
  } {
    const entries = new Map<string, Entry>();
    const refs = new Set<string>();
    const titles = new Map<string, string>();
    const entryOf = (form: string): Entry => {
      const known = entries.get(form);
      if (known !== undefined) return known;
      const made: Entry = { docs: origins(), forms: new Map(), assertions: [] };
      entries.set(form, made);
      return made;
    };
    const count = (form: string, label: string, origin: Origin, ref: string) => {
      const entry = entryOf(form);
      entry.docs[origin].add(ref);
      const spelling = entry.forms.get(label) ?? origins();
      entry.forms.set(label, spelling);
      spelling[origin].add(ref);
    };
    let offset = 0;
    for (;;) {
      const page = options.sources({
        libraryId: scope.id,
        includeKeywords: true,
        offset,
        limit: PAGE,
      });
      for (const row of page.rows) {
        refs.add(row.qualifiedRef);
        titles.set(row.qualifiedRef, row.title);
        for (const label of row.keywords ?? []) {
          const form = normalizeKeyword(label);
          if (form !== "") count(form, label, "extracted", row.qualifiedRef);
        }
      }
      offset += page.rows.length;
      if (page.rows.length === 0 || offset >= page.total) break;
      if (offset >= MAX_SOURCES)
        throw new Error("this library has more sources than keywords can be counted from");
    }
    // A written keyword is always a row, even when none of its documents is in scope.
    for (const assertion of listKeywordAssertions(scope.root)) {
      const entry = entryOf(assertion.form);
      entry.assertions.push(assertion);
      const spelling = entry.forms.get(assertion.label) ?? origins();
      entry.forms.set(assertion.label, spelling);
      for (const ref of assertion.refs)
        if (refs.has(ref)) count(assertion.form, assertion.label, assertion.origin, ref);
    }
    return { entries, refs, titles };
  }

  const distinct = (docs: Record<Origin, Set<string>>) =>
    new Set([...docs.extracted, ...docs.inferred, ...docs.manual]);
  const counts = (docs: Record<Origin, Set<string>>) => ({
    extracted: docs.extracted.size,
    inferred: docs.inferred.size,
    manual: docs.manual.size,
  });

  function rows(
    scope: LibraryScope,
    membership: ServerMembership | undefined,
    inferredRefs: boolean,
  ): Provenance[] {
    return [...scan(scope).entries]
      .sort(([a], [b]) => byText(a, b))
      .map(([normalForm, entry]) => ({
        libraryId: scope.id,
        normalForm,
        ...(membership === undefined
          ? {}
          : { inProject: membership.keyword(scope.id, normalForm) }),
        documentCount: distinct(entry.docs).size,
        ...counts(entry.docs),
        ...(inferredRefs && entry.docs.inferred.size > 0
          ? { inferredRefs: [...entry.docs.inferred].sort(byText) }
          : {}),
        forms: [...entry.forms]
          .sort(([a], [b]) => byText(a, b))
          .map(([label, docs]) => ({ label, ...counts(docs) })),
        assertions: entry.assertions.map(({ id, origin, by, ts, label }) => ({
          id,
          origin,
          by,
          ts,
          label,
        })),
      }));
  }

  /** What already holds this normal form: a keyword first, else a preferred term by its name. */
  function holder(form: string, scope: LibraryScope): ExistingKeyword | undefined {
    const { entries } = scan(scope);
    const concepts = listConcepts(scope.root);
    const termOf = (concept: VocabularyConcept) => ({
      id: concept.id,
      label: concept.preferredLabel,
    });
    const entry = entries.get(form);
    if (entry !== undefined) {
      const holding = concepts.find((concept) => concept.forms.includes(form));
      return {
        normalForm: form,
        reason: "keyword",
        label: [...entry.forms.keys()].sort(byText)[0] ?? form,
        documentCount: distinct(entry.docs).size,
        ...counts(entry.docs),
        ...(holding === undefined ? {} : { preferredTerm: termOf(holding) }),
      };
    }
    const named = concepts.find(
      (concept) =>
        concept.forms.includes(form) || normalizeKeyword(concept.preferredLabel) === form,
    );
    if (named === undefined) return undefined;
    const docs = origins();
    for (const member of named.forms)
      for (const origin of ["extracted", "inferred", "manual"] as const)
        for (const ref of entries.get(member)?.docs[origin] ?? []) docs[origin].add(ref);
    return {
      normalForm: form,
      reason: "preferred-term",
      label: named.preferredLabel,
      documentCount: distinct(docs).size,
      ...counts(docs),
      preferredTerm: termOf(named),
    };
  }

  function formOf(label: string): string {
    const form = normalizeKeyword(label.trim());
    if (form === "") throw new Error("label has no meaningful characters");
    return form;
  }

  return {
    /** The normal forms the sources of a library carry, and the keywords written in it. */
    forms: (libraryId: string): ReadonlySet<string> =>
      new Set(scan(options.scopes.read(libraryId)).entries.keys()),

    /** One library, or (absent) every library of the path, each row marked with its library. */
    provenance: (params: Methods["keywords.provenance"]["params"]) =>
      domain(() => {
        const scopes =
          params.libraryId === undefined
            ? options.scopes.all()
            : [options.scopes.read(params.libraryId)];
        const membership = options.membership?.();
        try {
          return {
            keywords: scopes
              .flatMap((scope) => rows(scope, membership, params.inferredRefs === true))
              .sort((a, b) => byText(a.normalForm, b.normalForm)),
          };
        } finally {
          membership?.close();
        }
      }),

    /** The references of one or several normal forms: declared first, else manual, else inferred when asked, each once. */
    documents: (params: Methods["keywords.documents"]["params"]) =>
      domain(() => {
        // One library, or (absent) every library of the path, as `keywords.provenance` does.
        const scopes =
          params.libraryId === undefined
            ? options.scopes.all()
            : [options.scopes.read(params.libraryId)];
        const found = new Map<string, "declared" | "manual" | "inferred">();
        const titles = new Map<string, string>();
        for (const scope of scopes) {
          const scanned = scan(scope);
          for (const [ref, title] of scanned.titles) titles.set(ref, title);
          for (const form of new Set(params.normalForms)) {
            const entry = scanned.entries.get(form);
            if (entry === undefined) continue;
            if (params.inferred === true)
              for (const ref of entry.docs.inferred)
                if (!found.has(ref)) found.set(ref, "inferred");
            for (const ref of entry.docs.manual)
              if (found.get(ref) !== "declared") found.set(ref, "manual");
            for (const ref of entry.docs.extracted) found.set(ref, "declared");
          }
        }
        return {
          documents: [...found]
            .sort(([a], [b]) => byText(a, b))
            .map(([qualifiedRef, origin]) => ({
              qualifiedRef,
              title: titles.get(qualifiedRef) ?? qualifiedRef,
              origin,
            })),
        };
      }),

    check: (params: Methods["keywords.manual.check"]["params"]) =>
      domain(() => {
        const normalForm = formOf(params.label);
        const existing = holder(normalForm, options.scopes.read(params.libraryId));
        return existing === undefined
          ? { normalForm, available: true }
          : { normalForm, available: false, existing };
      }),

    create: (params: Methods["keywords.manual.create"]["params"]) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const normalForm = formOf(params.label);
        const existing = holder(normalForm, scope);
        if (existing !== undefined)
          throw existing.preferredTerm === undefined
            ? refusal(
                "duplicate_keyword",
                `"{keyword}" already exists`,
                { keyword: normalForm },
                { existing },
              )
            : refusal(
                "duplicate_keyword",
                `"{keyword}" already exists under the preferred term "{term}"`,
                { keyword: normalForm, term: existing.preferredTerm.label },
                { existing },
              );
        const wanted = [...new Set(params.refs ?? [])];
        if (wanted.length > 0) {
          const { refs } = scan(scope);
          const missing = wanted.find((ref) => !refs.has(ref));
          if (missing !== undefined)
            throw new Error(`${missing} is not a source of library ${scope.id}`);
        }
        const written = await recordManualKeyword(scope.root, {
          label: params.label,
          refs: wanted,
          by: person,
          ts: options.now().toISOString(),
        });
        options.changed();
        return {
          keyword: {
            id: written.id,
            normalForm: written.form,
            label: written.label,
            refs: [...written.refs],
            by: written.by,
            ts: written.ts,
          },
        };
      }),
  };
}

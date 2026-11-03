/** A library's vocabulary over the protocol: preferred terms (concepts) that bind keyword normal forms of that library (ADR-0038). */
import { userInfo } from "node:os";
import {
  bindForms,
  listConcepts,
  renameConcept,
  unbindForm,
  type VocabularyConcept,
} from "@kinquiria/harness";
import { domain, domainAsync } from "./errors.js";
import type { ServerMembership } from "./keyword-selection.js";
import { requireOwnKeywords, type Sources } from "./library-keywords.js";
import type { LibraryScopes } from "./library-scope.js";

const describe = (event: VocabularyConcept["history"][number]): string => {
  switch (event.type) {
    case "concept.bound":
      return `Bound ${event.forms.length} forms as "${event.preferredLabel}"`;
    case "concept.extended":
      return `Added ${event.forms.join(", ")}`;
    case "concept.merged":
      return `Merged ${event.mergedIds.join(", ")}`;
    case "concept.unbound":
      return `Took out ${event.form}`;
    case "concept.renamed":
      return `Renamed "${event.from}" to "${event.preferredLabel}"`;
  }
};

export function createVocabularyService(options: {
  scopes: LibraryScopes;
  /** The rows of one library with their keywords; a preferred term may bind only these. */
  sources: Sources;
  now: () => Date;
  changed: () => void;
  /** What the project selected and cites (ADR-0038 decision 5); absent, concepts carry no `inProject`. */
  membership?: () => ServerMembership;
  /** Who is approving; a recorded claim, not an authentication. */
  person?: string;
}) {
  const approvedBy = options.person ?? `human:${userInfo().username}`;
  const view = (scope: { id: string; root: string }, withMembership = false) => {
    const membership = withMembership ? options.membership?.() : undefined;
    try {
      return viewOf(scope, membership);
    } finally {
      membership?.close();
    }
  };
  const viewOf = (scope: { id: string; root: string }, membership?: ServerMembership) => ({
    concepts: listConcepts(scope.root).map((c) => ({
      id: c.id,
      ...(membership === undefined ? {} : { inProject: membership.term(scope.id, c.id) }),
      preferredLabel: c.preferredLabel,
      forms: c.forms,
      createdBy: c.createdBy,
      createdTs: c.createdTs,
      history: c.history.map((e) => ({
        type: e.type,
        ts: e.ts,
        approvedBy: e.approvedBy,
        detail: describe(e),
      })),
    })),
  });
  const ts = () => options.now().toISOString();
  return {
    list: (params: { libraryId?: string }) =>
      domain(() => {
        const scope = options.scopes.read(params.libraryId);
        return { libraryId: scope.id, ...view(scope, true) };
      }),
    bind: (params: {
      libraryId?: string;
      forms: readonly string[];
      preferredLabel?: string;
      conceptId?: string;
    }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        requireOwnKeywords(
          options.sources,
          scope,
          params.forms.map((form) => form.trim()),
        );
        const outcome = await bindForms(scope.root, {
          forms: params.forms,
          ...(params.preferredLabel === undefined ? {} : { preferredLabel: params.preferredLabel }),
          ...(params.conceptId === undefined ? {} : { conceptId: params.conceptId }),
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return outcome;
      }),
    unbind: (params: { libraryId?: string; conceptId: string; form: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await unbindForm(scope.root, {
          conceptId: params.conceptId,
          form: params.form,
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return { concepts: view(scope).concepts.length };
      }),
    rename: (params: { libraryId?: string; conceptId: string; preferredLabel: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await renameConcept(scope.root, {
          conceptId: params.conceptId,
          preferredLabel: params.preferredLabel,
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return { concepts: view(scope).concepts.length };
      }),
  };
}

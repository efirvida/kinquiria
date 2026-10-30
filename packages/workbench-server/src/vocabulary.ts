/** The project's vocabulary over the protocol: concepts that bind keyword normal forms (ADR-0030 decision 10). */
import { userInfo } from "node:os";
import {
  bindForms,
  listConcepts,
  renameConcept,
  unbindForm,
  type VocabularyConcept,
} from "@kinquiria/harness";
import { domain, domainAsync } from "./errors.js";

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
  workspace: string;
  now: () => Date;
  changed: () => void;
  /** Who is approving; a recorded claim, not an authentication. */
  person?: string;
}) {
  const approvedBy = options.person ?? `human:${userInfo().username}`;
  const view = () => ({
    concepts: listConcepts(options.workspace).map((c) => ({
      id: c.id,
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
    list: () => domain(view),
    bind: (params: { forms: readonly string[]; preferredLabel?: string; conceptId?: string }) =>
      domainAsync(async () => {
        const outcome = await bindForms(options.workspace, {
          forms: params.forms,
          ...(params.preferredLabel === undefined ? {} : { preferredLabel: params.preferredLabel }),
          ...(params.conceptId === undefined ? {} : { conceptId: params.conceptId }),
          approvedBy,
          ts: ts(),
        });
        options.changed();
        return outcome;
      }),
    unbind: (params: { conceptId: string; form: string }) =>
      domainAsync(async () => {
        await unbindForm(options.workspace, { ...params, approvedBy, ts: ts() });
        options.changed();
        return { concepts: view().concepts.length };
      }),
    rename: (params: { conceptId: string; preferredLabel: string }) =>
      domainAsync(async () => {
        await renameConcept(options.workspace, { ...params, approvedBy, ts: ts() });
        options.changed();
        return { concepts: view().concepts.length };
      }),
  };
}

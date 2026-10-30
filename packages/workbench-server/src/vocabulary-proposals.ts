/** The project's vocabulary proposals over the protocol (ADR-0011, ADR-0030 decision 10): a person decides, nothing is bound by proposing. */
import { userInfo } from "node:os";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import {
  acceptProposal,
  blockedBy,
  type KeywordGroupInput,
  listConcepts,
  listVocabularyProposals,
  type Proposal,
  type ProposalExample,
  proposeFromKeywordGroups,
  proposeSameConcept,
  rejectProposal,
  splitProposal,
  withdrawProposal,
} from "@kinquiria/harness";
import { domain, domainAsync } from "./errors.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
/** Beyond this many sources the groups would be a sample, not the library; stop rather than propose from a part. */
const MAX_SOURCES = 50_000;
const EXAMPLES = 3;
const PROCEDURE = "procedure:keyword-groups";

type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];
type Listed = Methods["vocabulary.proposals.list"]["result"];

export function createVocabularyProposalsService(options: {
  workspace: string;
  now: () => Date;
  /** The rows of the project path with their keywords; the same port the Keywords view reads. */
  sources: Sources;
  proposalsChanged: () => void;
  vocabularyChanged: () => void;
  /** Who is deciding; a recorded claim, not an authentication. */
  person?: string;
}) {
  const approvedBy = options.person ?? `human:${userInfo().username}`;
  const ts = () => options.now().toISOString();

  function view(state?: Proposal["state"]): Listed {
    const concepts = listConcepts(options.workspace);
    const all = listVocabularyProposals(options.workspace);
    const shown = (
      state === undefined ? all : all.filter((proposal) => proposal.state === state)
    ).map((proposal): Listed["proposals"][number] => {
      const blocked = proposal.state === "pending" ? blockedBy(proposal, concepts) : undefined;
      const { kind, forms, labels, sourceCounts, examples, ...rest } = proposal as Proposal & {
        labels?: readonly string[];
        sourceCounts?: readonly number[];
        examples?: readonly ProposalExample[];
      };
      return {
        ...rest,
        kind,
        forms,
        labels: forms.map((form, at) => labels?.[at] ?? form),
        sourceCounts: sourceCounts ?? [],
        examples: (examples ?? []).map((example) => ({ ...example })),
        rules: forms.map((form, at) => {
          const concept = concepts.find((c) => c.forms.includes(form));
          return {
            form,
            label: labels?.[at] ?? form,
            ...(concept === undefined
              ? {}
              : { conceptId: concept.id, conceptLabel: concept.preferredLabel }),
          };
        }),
        ...(blocked === undefined ? {} : { blocked }),
      };
    });
    const pending = all.filter((proposal) => proposal.state === "pending");
    return {
      proposals: shown,
      counts: {
        pending: pending.length,
        unstable: pending.filter((p) => p.verdict === "unstable").length,
        cannotTell: pending.filter((p) => p.verdict === "cannot-tell").length,
        blocked: pending.filter((p) => blockedBy(p, listConcepts(options.workspace)) !== undefined)
          .length,
      },
    };
  }

  /** Group the printed keywords of the whole path by normal form, as the Keywords view does. */
  function collect() {
    const groups = new Map<string, { sources: Set<string>; labels: Map<string, Set<string>> }>();
    const titles = new Map<string, ProposalExample>();
    let offset = 0;
    for (;;) {
      const page = options.sources({ includeKeywords: true, offset, limit: PAGE });
      for (const row of page.rows) {
        titles.set(row.qualifiedRef, {
          ref: row.qualifiedRef,
          title: row.title,
          ...(row.year === undefined ? {} : { year: row.year }),
        });
        for (const label of row.keywords ?? []) {
          const form = normalizeKeyword(label);
          if (form === "") continue;
          const group = groups.get(form) ?? {
            sources: new Set<string>(),
            labels: new Map<string, Set<string>>(),
          };
          groups.set(form, group);
          group.sources.add(row.qualifiedRef);
          const printed = group.labels.get(label) ?? new Set<string>();
          printed.add(row.qualifiedRef);
          group.labels.set(label, printed);
        }
      }
      offset += page.rows.length;
      if (page.rows.length === 0 || offset >= page.total) break;
      if (offset >= MAX_SOURCES)
        throw new Error("this project has more sources than proposals can be generated from");
    }
    const inputs: KeywordGroupInput[] = [...groups.entries()].map(([normalForm, group]) => ({
      normalForm,
      sourceCount: group.sources.size,
      sources: group.sources,
      labels: [...group.labels.entries()].map(([label, refs]) => ({
        label,
        sourceCount: refs.size,
      })),
    }));
    return {
      inputs,
      sourcesOf: (form: string) => groups.get(form)?.sources ?? new Set<string>(),
      titles,
    };
  }

  return {
    list: (params: { state?: Proposal["state"] }) => domain(() => view(params.state)),

    generate: () =>
      domainAsync(async () => {
        const { inputs, sourcesOf, titles } = collect();
        const concepts = listConcepts(options.workspace);
        const sameConcept = (forms: readonly string[]) =>
          concepts.some((concept) => forms.every((form) => concept.forms.includes(form)));
        let withdrawn = 0;
        for (const proposal of listVocabularyProposals(options.workspace)) {
          if (proposal.state !== "pending" || !sameConcept(proposal.forms)) continue;
          await withdrawProposal(options.workspace, {
            proposalId: proposal.id,
            reason: "Its forms are already one concept",
            by: PROCEDURE,
            ts: ts(),
          });
          withdrawn++;
        }
        let proposed = 0;
        let known = 0;
        for (const draft of proposeFromKeywordGroups(inputs)) {
          if (sameConcept(draft.forms)) continue;
          const sets = draft.forms.map(sourcesOf);
          const both = [...(sets[0] ?? [])]
            .filter((ref) => sets.every((set) => set.has(ref)))
            .sort();
          const rest = sets
            .flatMap((set) => [...set])
            .filter((ref) => !both.includes(ref))
            .sort();
          const examples = [...new Set([...both, ...rest])]
            .slice(0, EXAMPLES)
            .flatMap((ref) => titles.get(ref) ?? []);
          const outcome = await proposeSameConcept(options.workspace, {
            ...draft,
            examples,
            proposedBy: PROCEDURE,
            ts: ts(),
          });
          if (outcome.created) proposed++;
          else known++;
        }
        if (proposed > 0 || withdrawn > 0) options.proposalsChanged();
        return { groups: inputs.length, proposed, known, withdrawn };
      }),

    accept: (params: { proposalId: string; preferredLabel?: string }) =>
      domainAsync(async () => {
        const outcome = await acceptProposal(options.workspace, {
          proposalId: params.proposalId,
          ...(params.preferredLabel === undefined ? {} : { preferredLabel: params.preferredLabel }),
          approvedBy,
          ts: ts(),
        });
        options.vocabularyChanged();
        options.proposalsChanged();
        return outcome;
      }),

    reject: (params: { proposalId: string; reason?: string }) =>
      domainAsync(async () => {
        await rejectProposal(options.workspace, { ...params, approvedBy, ts: ts() });
        options.proposalsChanged();
        return { pending: view().counts.pending };
      }),

    split: (params: { proposalId: string; reason?: string }) =>
      domainAsync(async () => {
        await splitProposal(options.workspace, { ...params, approvedBy, ts: ts() });
        options.proposalsChanged();
        return { pending: view().counts.pending };
      }),
  };
}

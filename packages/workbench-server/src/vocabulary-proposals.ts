/** A library's vocabulary proposals over the protocol (ADR-0011, ADR-0038): a person decides, nothing is bound by proposing. */
import { lstatSync, readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { personActorId } from "@kinquiria/core/person";
import { parseVocabularyFile, VocabularyFileError } from "@kinquiria/formats";
import {
  acceptProposal,
  blockedBy,
  importPath,
  type KeywordGroupInput,
  listConcepts,
  listKeywordAssertions,
  listVocabularyProposals,
  type Proposal,
  type ProposalDraft,
  type ProposalExample,
  type ProposalVocabulary,
  proposeFromKeywordGroups,
  proposeFromVocabulary,
  proposeSameConcept,
  recordInferredKeyword,
  rejectProposal,
  reopenProposal,
  splitProposal,
  withdrawKeyword,
  withdrawProposal,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import { keywordFormsOf, requireOwnKeywords } from "./library-keywords.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
/** Beyond this many sources the groups would be a sample, not the library; stop rather than propose from a part. */
const MAX_SOURCES = 50_000;
const EXAMPLES = 3;
const PROCEDURE = "procedure:keyword-groups";
/** The origins of a suggestion made from how the words are written, with no model. */
const SPELLED: ReadonlySet<string> = new Set(["acronym", "normal-form-variant", "similarity"]);
/** The largest vocabulary read; MSC2020 and the OpenAlex topics are under 10 MB. */
const MAX_BYTES = 64 * 1024 * 1024;

/** Where a keyword that came from a vocabulary says it comes from. */
const subjectOf = ({ name, code }: ProposalVocabulary) =>
  `subject of ${name}${code === undefined ? "" : ` (${code})`}`;

type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];
type Listed = Methods["vocabulary.proposals.list"]["result"];

export function createVocabularyProposalsService(options: {
  projectDir: string;
  scopes: LibraryScopes;
  now: () => Date;
  /** The rows of one library with their keywords; the same port the Keywords view reads. */
  sources: Sources;
  proposalsChanged: () => void;
  vocabularyChanged: () => void;
  /** Who is deciding; a recorded claim, not an authentication. */
}) {
  const ts = () => options.now().toISOString();

  function view(scope: LibraryScope, state?: Proposal["state"]): Listed {
    const concepts = listConcepts(scope.root);
    const all = listVocabularyProposals(scope.root);
    const shown = (
      state === undefined ? all : all.filter((proposal) => proposal.state === state)
    ).map((proposal): Listed["proposals"][number] => {
      const blocked = proposal.state === "pending" ? blockedBy(proposal, concepts) : undefined;
      const {
        kind,
        forms,
        labels,
        sourceCounts,
        examples,
        added: _,
        ...rest
      } = proposal as Proposal & {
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
        blocked: pending.filter((p) => blockedBy(p, concepts) !== undefined).length,
      },
      libraryId: scope.id,
    };
  }

  /** Group the printed keywords of one library by normal form, as the Keywords view does. */
  function collect(scope: LibraryScope) {
    const groups = new Map<string, { sources: Set<string>; labels: Map<string, Set<string>> }>();
    const titles = new Map<string, ProposalExample>();
    let offset = 0;
    for (;;) {
      const page = options.sources({
        libraryId: scope.id,
        includeKeywords: true,
        offset,
        limit: PAGE,
      });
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
        throw new Error("this library has more sources than proposals can be generated from");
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

  /** Whether some forms are already one term. */
  function oneConcept(scope: LibraryScope) {
    const concepts = listConcepts(scope.root);
    return (forms: readonly string[]) =>
      concepts.some((concept) => forms.every((form) => concept.forms.includes(form)));
  }

  /** Write the drafts as proposals that wait, each with the references a person can judge it by. */
  async function propose(
    scope: LibraryScope,
    drafts: readonly ProposalDraft[],
    { sourcesOf, titles }: Pick<ReturnType<typeof collect>, "sourcesOf" | "titles">,
    proposedBy: string,
  ) {
    let proposed = 0;
    let known = 0;
    for (const draft of drafts) {
      const sets = draft.forms.filter((form) => form !== draft.vocabulary?.adds).map(sourcesOf);
      const both = [...(sets[0] ?? [])].filter((ref) => sets.every((set) => set.has(ref))).sort();
      const rest = sets
        .flatMap((set) => [...set])
        .filter((ref) => !both.includes(ref))
        .sort();
      const examples = [...new Set([...both, ...rest])]
        .slice(0, EXAMPLES)
        .flatMap((ref) => titles.get(ref) ?? []);
      const outcome = await proposeSameConcept(scope.root, {
        ...draft,
        ...(sets.length < 2 ? {} : { inBoth: both.length }),
        examples,
        proposedBy,
        ts: ts(),
      });
      if (outcome.created) proposed++;
      else known++;
    }
    return { proposed, known };
  }

  /** The vocabulary in the file the person chose; it may be outside the project, as a file of references may. */
  function read(path: string) {
    const file = importPath(options.projectDir, path, true);
    const stat = lstatSync(file);
    if (!stat.isFile()) throw refusal("rejected", "not a file");
    if (stat.size > MAX_BYTES) throw refusal("rejected", "the vocabulary is over 64 MB");
    try {
      return parseVocabularyFile(basename(file), readFileSync(file, "utf8"));
    } catch (error) {
      if (error instanceof VocabularyFileError)
        throw new MethodError("not_a_vocabulary", error.message);
      throw error;
    }
  }

  return {
    list: (params: { libraryId?: string; state?: Proposal["state"] }) =>
      domain(() => view(options.scopes.read(params.libraryId), params.state)),

    generate: (params: { libraryId?: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const { inputs, sourcesOf, titles } = collect(scope);
        const sameConcept = oneConcept(scope);
        const drafts = proposeFromKeywordGroups(inputs).filter(
          (draft) => !sameConcept(draft.forms),
        );
        const pairOf = (forms: readonly string[]) => [...forms].sort().join("\n");
        const stands = new Set(drafts.map((draft) => pairOf(draft.forms)));
        let withdrawn = 0;
        for (const proposal of listVocabularyProposals(scope.root)) {
          if (proposal.state !== "pending") continue;
          const done = sameConcept(proposal.forms);
          // What the spelling suggested once and does not suggest now; what a person or a model proposed stays.
          const dropped =
            proposal.proposedBy === PROCEDURE &&
            SPELLED.has(proposal.origin) &&
            !stands.has(pairOf(proposal.forms));
          if (!done && !dropped) continue;
          await withdrawProposal(scope.root, {
            proposalId: proposal.id,
            reason: done
              ? "Its forms are already one concept"
              : "Their spelling no longer suggests one concept",
            by: PROCEDURE,
            ts: ts(),
          });
          withdrawn++;
        }
        const { proposed, known } = await propose(scope, drafts, { sourcesOf, titles }, PROCEDURE);
        if (proposed > 0 || withdrawn > 0) options.proposalsChanged();
        return { groups: inputs.length, proposed, known, withdrawn };
      }),

    importFile: (params: { libraryId?: string; path: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const { title, subjects } = read(params.path);
        const vocabulary = title || basename(params.path, extname(params.path));
        const { inputs, ...found } = collect(scope);
        const drafts = proposeFromVocabulary(vocabulary, subjects, inputs);
        const sameConcept = oneConcept(scope);
        const fresh = drafts.filter((draft) => !sameConcept(draft.forms));
        const { proposed, known } = await propose(
          scope,
          fresh,
          found,
          `procedure:vocabulary ${vocabulary}`,
        );
        if (proposed > 0) options.proposalsChanged();
        return {
          vocabulary,
          subjects: subjects.length,
          proposed,
          known: known + drafts.length - fresh.length,
        };
      }),

    accept: (params: { libraryId?: string; proposalId: string; preferredLabel?: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const proposal = listVocabularyProposals(scope.root).find(
          (p) => p.id === params.proposalId,
        );
        if (proposal === undefined)
          throw refusal("not_found", "proposal {proposalId} does not exist", {
            proposalId: params.proposalId,
          });
        const { vocabulary } = proposal;
        const adds = vocabulary?.adds;
        requireOwnKeywords(
          options.sources,
          scope,
          proposal.forms.filter((form) => form !== adds),
        );
        // The name of the subject becomes a keyword of the library, that no reference has, before a term can hold it.
        if (
          proposal.state === "pending" &&
          vocabulary !== undefined &&
          adds !== undefined &&
          !keywordFormsOf(options.sources, scope).has(adds)
        )
          await recordInferredKeyword(scope.root, {
            label: proposal.labels?.[proposal.forms.indexOf(adds)] ?? adds,
            refs: [],
            proposedBy: proposal.proposedBy,
            procedure: subjectOf(vocabulary),
            acceptedBy: personActorId(),
            ts: ts(),
          });
        const outcome = await acceptProposal(scope.root, {
          proposalId: params.proposalId,
          ...(params.preferredLabel === undefined ? {} : { preferredLabel: params.preferredLabel }),
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.vocabularyChanged();
        options.proposalsChanged();
        return outcome;
      }),

    reject: (params: { libraryId?: string; proposalId: string; reason?: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await rejectProposal(scope.root, {
          proposalId: params.proposalId,
          ...(params.reason === undefined ? {} : { reason: params.reason }),
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.proposalsChanged();
        return { pending: view(scope).counts.pending };
      }),

    split: (params: { libraryId?: string; proposalId: string; reason?: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await splitProposal(scope.root, {
          proposalId: params.proposalId,
          ...(params.reason === undefined ? {} : { reason: params.reason }),
          approvedBy: personActorId(),
          ts: ts(),
        });
        options.proposalsChanged();
        return { pending: view(scope).counts.pending };
      }),

    reopen: (params: { libraryId?: string; proposalId: string }) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        await reopenProposal(scope.root, {
          proposalId: params.proposalId,
          approvedBy: personActorId(),
          ts: ts(),
        });
        // The name that accepting wrote goes with the decision, unless a term holds it by now.
        const { vocabulary } =
          listVocabularyProposals(scope.root).find((p) => p.id === params.proposalId) ?? {};
        const form = vocabulary?.adds;
        const written = listKeywordAssertions(scope.root).filter((entry) => entry.form === form);
        if (
          vocabulary !== undefined &&
          form !== undefined &&
          written.length === 1 &&
          written[0]?.procedure === subjectOf(vocabulary) &&
          !listConcepts(scope.root).some((concept) => concept.forms.includes(form))
        )
          await withdrawKeyword(scope.root, { form, by: personActorId(), ts: ts() });
        options.vocabularyChanged();
        options.proposalsChanged();
        return { pending: view(scope).counts.pending };
      }),
  };
}

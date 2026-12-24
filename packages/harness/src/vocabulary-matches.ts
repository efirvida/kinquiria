/**
 * What a controlled vocabulary says about the keywords of a library (ADR-0011 decision 1 b): that two of them name one
 * subject, or that one of them is another name of a subject. It only proposes, and it names the vocabulary. Pure.
 */
import { normalizeKeyword } from "@kinquiria/library/keywords";
import type { KeywordGroupInput, ProposalDraft } from "./vocabulary-proposals.js";

/** A subject of the vocabulary: the name it prefers and the others it gives. */
export interface SubjectNames {
  readonly code?: string;
  readonly label: string;
  readonly others: readonly string[];
}

/** The label more references print; a tie goes to the one that sorts first. */
export const printedLabel = (group: KeywordGroupInput): string =>
  [...group.labels].sort((a, b) => b.sourceCount - a.sourceCount || (a.label < b.label ? -1 : 1))[0]
    ?.label ?? group.normalForm;

/**
 * One draft for each subject that matches, by normal form alone. A keyword that is just the name of its subject has
 * nothing to add, and one that several subjects claim is not decided here: a wrong suggestion costs a person's attention.
 */
export function proposeFromVocabulary(
  vocabulary: string,
  subjects: readonly SubjectNames[],
  groups: readonly KeywordGroupInput[],
): ProposalDraft[] {
  const byForm = new Map(groups.map((group) => [group.normalForm, group]));
  const matches = subjects.flatMap((subject) => {
    const forms = new Set([subject.label, ...subject.others].map(normalizeKeyword));
    const found = [...forms].flatMap((form) => byForm.get(form) ?? []);
    return found.length === 0 ? [] : [{ subject, found }];
  });
  const claims = new Map<string, number>();
  for (const { found } of matches)
    for (const { normalForm } of found) claims.set(normalForm, (claims.get(normalForm) ?? 0) + 1);

  const drafts = new Map<string, ProposalDraft>();
  for (const { subject, found } of matches) {
    const name = normalizeKeyword(subject.label);
    const [only] = found;
    const adds =
      found.length === 1 &&
      only !== undefined &&
      name !== "" &&
      only.normalForm !== name &&
      claims.get(only.normalForm) === 1;
    if (found.length < 2 && !adds) continue;
    const forms = found.map((group) => group.normalForm);
    if (adds) forms.unshift(name);
    const key = [...forms].sort().join("\u0000");
    if (drafts.has(key)) continue;
    drafts.set(key, {
      forms,
      labels: [...(adds ? [subject.label] : []), ...found.map(printedLabel)],
      sourceCounts: [...(adds ? [0] : []), ...found.map((group) => group.sourceCount)],
      preferredLabel: subject.label,
      origin: "vocabulary",
      evidence: `${vocabulary} lists them as names of one subject`,
      procedure: "names of one subject in a vocabulary",
      vocabulary: {
        name: vocabulary,
        ...(subject.code === undefined ? {} : { code: subject.code }),
        ...(adds ? { adds: name } : {}),
      },
    });
  }
  return [...drafts.values()];
}

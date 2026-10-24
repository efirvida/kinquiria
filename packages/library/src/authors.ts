/**
 * Author name keys and merge proposals — ADR-0011 decisions 5 and 6.
 *
 * Nothing here merges people. A name key is a comparison aid, and a proposal is
 * a candidate for a person to confirm: a shared ORCID is the strongest basis; a
 * matching name key counts only together with a shared coauthor; the same name
 * alone proposes nothing; conflicting ORCIDs rule a merge out.
 */

import type { AuthorRecord, AuthorshipRecord } from "./records.js";

export interface AuthorNameKey {
  /** Family name folded for comparison, particles kept. */
  readonly family: string;
  /** Initials of the given names, folded. */
  readonly initials: string;
}

const PARTICLES = new Set([
  "van",
  "von",
  "de",
  "del",
  "della",
  "der",
  "den",
  "di",
  "da",
  "du",
  "la",
  "le",
  "ten",
  "ter",
  "bin",
  "ibn",
  "al",
]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function authorNameKey(name: string): AuthorNameKey {
  const comma = name.indexOf(",");
  let family: string[];
  let given: string[];
  if (comma >= 0) {
    family = fold(name.slice(0, comma)).split(" ");
    given = fold(name.slice(comma + 1)).split(" ");
  } else {
    const words = fold(name)
      .split(" ")
      .filter((word) => !SUFFIXES.has(word));
    let start = words.length - 1;
    while (start > 0 && PARTICLES.has(words[start - 1] as string)) start--;
    family = words.slice(start);
    given = words.slice(0, start);
  }
  const clean = (words: string[]) => words.filter((word) => word !== "" && !SUFFIXES.has(word));
  family = clean(family);
  given = clean(given);
  return { family: family.join(" "), initials: given.map((word) => word[0]).join("") };
}

export interface AuthorMergeProposal {
  /** Ordered pair of author ids. */
  readonly authorIds: readonly [string, string];
  readonly basis: "orcid" | "name+coauthor";
  readonly evidence: readonly string[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function proposeAuthorMerges(
  authors: readonly AuthorRecord[],
  authorships: readonly AuthorshipRecord[],
): AuthorMergeProposal[] {
  const sorted = [...authors].sort((a, b) => byText(a.id, b.id));
  const orcidsOf = (author: AuthorRecord) => new Set(author.orcids.map((o) => o.value));
  const versionsOf = new Map<string, Set<string>>();
  const membersOf = new Map<string, Set<string>>();
  for (const { authorId, sourceVersionId } of authorships) {
    versionsOf.set(authorId, (versionsOf.get(authorId) ?? new Set()).add(sourceVersionId));
    membersOf.set(sourceVersionId, (membersOf.get(sourceVersionId) ?? new Set()).add(authorId));
  }
  const coauthors = (id: string) => {
    const found = new Set<string>();
    for (const version of versionsOf.get(id) ?? [])
      for (const other of membersOf.get(version) ?? []) if (other !== id) found.add(other);
    return found;
  };

  const proposals: AuthorMergeProposal[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i] as AuthorRecord;
      const b = sorted[j] as AuthorRecord;
      const orcidsA = orcidsOf(a);
      const orcidsB = orcidsOf(b);
      const sharedOrcid = [...orcidsA].filter((value) => orcidsB.has(value));
      if (sharedOrcid.length > 0) {
        proposals.push({
          authorIds: [a.id, b.id],
          basis: "orcid",
          evidence: sharedOrcid.map((value) => `shared ORCID ${value}`),
        });
        continue;
      }
      if (orcidsA.size > 0 && orcidsB.size > 0) continue; // conflicting ORCIDs rule it out
      const keyA = authorNameKey(a.displayName);
      const keyB = authorNameKey(b.displayName);
      if (
        keyA.family === "" ||
        keyA.family !== keyB.family ||
        keyA.initials[0] !== keyB.initials[0]
      )
        continue;
      const shared = [...coauthors(a.id)].filter((id) => coauthors(b.id).has(id)).sort(byText);
      if (shared.length === 0) continue;
      proposals.push({
        authorIds: [a.id, b.id],
        basis: "name+coauthor",
        evidence: [
          `same name key ${keyA.family}/${keyA.initials[0] ?? ""}`,
          ...shared.map((id) => `shared coauthor ${id}`),
        ],
      });
    }
  }
  return proposals;
}

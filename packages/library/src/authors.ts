/**
 * Author name keys, merge proposals and the people a person confirmed — ADR-0011 decisions 5 and 6.
 *
 * Nothing here merges people by itself. A name key is a comparison aid, and a proposal is
 * a candidate for a person to confirm: a shared ORCID is the strongest basis; a
 * matching name key counts only together with a shared coauthor; the same name
 * alone proposes nothing; conflicting ORCIDs rule a merge out.
 */

import type { AuthorDecisionRecord, AuthorRecord, AuthorshipRecord } from "./records.js";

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

interface NameParts {
  readonly family: string;
  /** The given names and initials, folded, in order. */
  readonly given: readonly string[];
}

function nameParts(name: string): NameParts {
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
  return { family: family.join(" "), given };
}

export function authorNameKey(name: string): AuthorNameKey {
  const { family, given } = nameParts(name);
  return { family, initials: given.map((word) => word[0]).join("") };
}

/** Whether two printed names can be one person's: "C. Okonkwo" and "Chidi Okonkwo", not "Carla" and "Chidi". */
function namesAgree(a: NameParts, b: NameParts): boolean {
  if (a.family !== b.family) return false;
  return a.given
    .slice(0, b.given.length)
    .every((word, at) => word.startsWith(b.given[at] ?? "") || b.given[at]?.startsWith(word));
}

/** The author records of one library that may be one person. */
export interface AuthorMergeProposal {
  /** Two or more author records, sorted. */
  readonly authorIds: readonly string[];
  /** The names they are printed with, the most common first. */
  readonly names: readonly string[];
  readonly basis: "orcid" | "name+coauthor" | "name+openalex";
  /** The names of the coauthors that two or more of them share. */
  readonly coauthors: readonly string[];
  readonly evidence: readonly string[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const groupKey = (ids: readonly string[]) => [...new Set(ids)].sort(byText).join("+");

/** The decision in force about each group of author records: the latest one, and none once it was withdrawn. */
export function authorDecisionsInForce(
  decisions: readonly AuthorDecisionRecord[],
): AuthorDecisionRecord[] {
  const latest = new Map<string, AuthorDecisionRecord>();
  for (const decision of decisions) latest.set(groupKey(decision.authorIds), decision);
  return [...latest.values()].filter(({ decision }) => decision !== "undecided");
}

/** The person each author record is: its own id, or the first id of those a person said are the same. */
export function peopleOf(
  decisions: readonly AuthorDecisionRecord[] | undefined,
): (authorId: string) => string {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let at = id;
    for (let next = parent.get(at); next !== undefined; next = parent.get(at)) at = next;
    return at;
  };
  for (const { authorIds, decision } of authorDecisionsInForce(decisions ?? [])) {
    if (decision !== "same-person") continue;
    for (const id of authorIds.slice(1)) {
      const [first, second] = [find(authorIds[0] as string), find(id)].sort(byText);
      if (first !== second) parent.set(second as string, first as string);
    }
  }
  return find;
}

/**
 * The same records with every author a person joined counted as one. The authorships keep what each work prints;
 * only the author they point at changes, and the joined author takes the most complete of its names.
 */
export function withPeople<
  State extends {
    readonly authors: readonly AuthorRecord[];
    readonly authorships: readonly AuthorshipRecord[];
    readonly authorDecisions?: readonly AuthorDecisionRecord[];
  },
>(state: State): State {
  const person = peopleOf(state.authorDecisions);
  if (state.authors.every(({ id }) => person(id) === id)) return state;
  const authors = new Map<string, AuthorRecord>();
  for (const author of state.authors) {
    const id = person(author.id);
    const held = authors.get(id);
    authors.set(
      id,
      held === undefined
        ? { ...author, id }
        : {
            ...(author.displayName.length > held.displayName.length ? author : held),
            id,
            orcids: [...held.orcids, ...author.orcids],
            aliases: [...held.aliases, ...author.aliases],
            ...(held.providerIds === undefined && author.providerIds === undefined
              ? {}
              : { providerIds: [...(held.providerIds ?? []), ...(author.providerIds ?? [])] }),
          },
    );
  }
  return {
    ...state,
    authors: [...authors.values()],
    authorships: state.authorships.map((item) => ({ ...item, authorId: person(item.authorId) })),
  };
}

/** Several author records seen as one: a person already confirmed, or a group a proposal is building. */
interface Group {
  readonly ids: string[];
  readonly names: NameParts[];
  readonly orcids: Set<string>;
  readonly numbers: Set<string>;
  readonly versions: Set<string>;
  /** By name key, the name a coauthor is printed with. */
  readonly coauthors: Map<string, string>;
  readonly shared: Map<string, string>;
  basis?: AuthorMergeProposal["basis"];
}

/**
 * Which author records may be one person, for a person to say. Records are joined when an ORCID is the same, or when
 * their names agree and either a coauthor of the same name signs with both or OpenAlex gives both one number; never when their ORCIDs differ, when both sign one
 * work, or when a person said they are different. A coauthor is compared by name because an author without an ORCID has
 * a record of their own in every work.
 */
export function proposeAuthorMerges(
  authors: readonly AuthorRecord[],
  authorships: readonly AuthorshipRecord[],
  decisions: readonly AuthorDecisionRecord[] = [],
): AuthorMergeProposal[] {
  const sorted = [...authors].sort((a, b) => byText(a.id, b.id));
  const byId = new Map(sorted.map((author) => [author.id, author]));
  const parts = new Map(sorted.map((author) => [author.id, nameParts(author.displayName)]));
  const keyOf = (id: string): string => {
    const { family, given } = parts.get(id) ?? { family: "", given: [] };
    return family === "" ? "" : `${family}/${given[0]?.[0] ?? ""}`;
  };
  const versionsOf = new Map<string, Set<string>>();
  const membersOf = new Map<string, Set<string>>();
  for (const { authorId, sourceVersionId } of authorships) {
    versionsOf.set(authorId, (versionsOf.get(authorId) ?? new Set()).add(sourceVersionId));
    membersOf.set(sourceVersionId, (membersOf.get(sourceVersionId) ?? new Set()).add(authorId));
  }
  const person = peopleOf(decisions);
  const apart = authorDecisionsInForce(decisions)
    .filter(({ decision }) => decision === "different-people")
    .map(({ authorIds }) => new Set(authorIds));

  const groups = new Map<string, Group>();
  for (const author of sorted) {
    const id = person(author.id);
    const group: Group = groups.get(id) ?? {
      ids: [],
      names: [],
      orcids: new Set(),
      numbers: new Set(),
      versions: new Set(),
      coauthors: new Map(),
      shared: new Map(),
    };
    groups.set(id, group);
    group.ids.push(author.id);
    const name = parts.get(author.id) as NameParts;
    if (!group.names.some((held) => held.given.join(" ") === name.given.join(" ")))
      group.names.push(name);
    for (const { value } of author.orcids) group.orcids.add(value);
    for (const { value } of author.providerIds ?? []) group.numbers.add(value);
    for (const version of versionsOf.get(author.id) ?? []) {
      group.versions.add(version);
      for (const other of membersOf.get(version) ?? []) {
        const key = keyOf(other);
        if (other !== author.id && key !== "" && !group.coauthors.has(key))
          group.coauthors.set(key, byId.get(other)?.displayName ?? other);
      }
    }
  }

  const common = (a: Group, b: Group) =>
    [...a.coauthors].filter(([key]) => b.coauthors.has(key)) as [string, string][];
  /** Why two groups may be one person; undefined when nothing says so, or something says they are not. */
  const link = (a: Group, b: Group): AuthorMergeProposal["basis"] | undefined => {
    if (apart.some((set) => a.ids.some((id) => set.has(id)) && b.ids.some((id) => set.has(id))))
      return undefined;
    if ([...a.orcids].some((value) => b.orcids.has(value))) return "orcid";
    if (a.orcids.size > 0 && b.orcids.size > 0) return undefined; // conflicting ORCIDs rule it out
    if ([...a.versions].some((version) => b.versions.has(version))) return undefined;
    if (!a.names.every((x) => b.names.every((y) => namesAgree(x, y)))) return undefined;
    if (common(a, b).length > 0) return "name+coauthor";
    return [...a.numbers].some((value) => b.numbers.has(value)) ? "name+openalex" : undefined;
  };

  // Only records that share an ORCID or a name key are compared.
  const buckets = new Map<string, Group[]>();
  for (const group of groups.values())
    for (const key of new Set([...group.orcids, ...group.ids.map(keyOf)]))
      if (key !== "" && !key.endsWith("/")) buckets.set(key, [...(buckets.get(key) ?? []), group]);
  const joined = new Map<Group, Group>();
  const now = (group: Group): Group => {
    let at = group;
    for (let next = joined.get(at); next !== undefined; next = joined.get(at)) at = next;
    return at;
  };
  for (const bucket of buckets.values())
    for (let i = 0; i < bucket.length; i++)
      for (let j = i + 1; j < bucket.length; j++) {
        const a = now(bucket[i] as Group);
        const b = now(bucket[j] as Group);
        const basis = a === b ? undefined : link(a, b);
        if (basis === undefined) continue;
        for (const [key, name] of [...common(a, b), ...b.shared]) a.shared.set(key, name);
        a.ids.push(...b.ids);
        a.names.push(...b.names);
        for (const value of b.orcids) a.orcids.add(value);
        for (const value of b.numbers) a.numbers.add(value);
        for (const version of b.versions) a.versions.add(version);
        for (const [key, name] of b.coauthors)
          if (!a.coauthors.has(key)) a.coauthors.set(key, name);
        a.basis = a.basis === "orcid" || basis === "orcid" || b.basis === "orcid" ? "orcid" : basis;
        joined.set(b, a);
      }

  const proposals: AuthorMergeProposal[] = [];
  for (const group of groups.values()) {
    if (joined.has(group) || group.basis === undefined) continue;
    const authorIds = [...group.ids].sort(byText);
    const times = new Map<string, number>();
    for (const id of authorIds) {
      const name = byId.get(id)?.displayName ?? id;
      times.set(name, (times.get(name) ?? 0) + 1);
    }
    const coauthors = [...group.shared.values()].sort(byText);
    proposals.push({
      authorIds,
      names: [...times].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([name]) => name),
      basis: group.basis,
      coauthors,
      evidence: [
        ...(group.basis === "orcid"
          ? [...group.orcids].sort(byText).map((value) => `shared ORCID ${value}`)
          : [`same name key ${keyOf(authorIds[0] as string)}`]),
        ...(group.basis === "name+openalex" ? ["same author number in OpenAlex"] : []),
        ...coauthors.map((name) => `shared coauthor ${name}`),
      ],
    });
  }
  return proposals.sort((a, b) => byText(a.authorIds[0] as string, b.authorIds[0] as string));
}

/** What the works say about a group of author records, for the person who decides whether they are one. */
export interface PeopleEvidence {
  /** Each printed name, with how many works print it and whether one of its records has an ORCID. */
  readonly names: readonly { name: string; references: number; orcid: boolean }[];
  /** The works any of them signs. */
  readonly references: number;
  /** The names of the coauthors that sign with two or more of the records. */
  readonly coauthors: readonly string[];
  readonly sameOrcid: boolean;
  /** OpenAlex gives two or more of the records one author number. */
  readonly sameOpenAlex: boolean;
  /** An affiliation that two or more of the records print. */
  readonly affiliation?: string;
}

export function peopleEvidence(
  state: {
    readonly authors: readonly AuthorRecord[];
    readonly authorships: readonly AuthorshipRecord[];
    readonly versions: readonly { readonly id: string; readonly sourceId: string }[];
  },
  authorIds: readonly string[],
): PeopleEvidence {
  const wanted = new Set(authorIds);
  const byId = new Map(state.authors.map((author) => [author.id, author]));
  const sourceOf = new Map(state.versions.map(({ id, sourceId }) => [id, sourceId]));
  const signed = state.authorships.filter(({ authorId }) => wanted.has(authorId));
  const records = authorIds.flatMap((id) => byId.get(id) ?? []);
  const worksOf = (ids: ReadonlySet<string>) =>
    new Set(
      signed.flatMap((item) =>
        ids.has(item.authorId) ? [sourceOf.get(item.sourceVersionId) ?? item.sourceVersionId] : [],
      ),
    ).size;
  const names = [...new Set(records.map((record) => record.displayName))].map((name) => {
    const own = records.filter((record) => record.displayName === name);
    return {
      name,
      references: worksOf(new Set(own.map(({ id }) => id))),
      orcid: own.some(({ orcids }) => orcids.length > 0),
    };
  });
  /** What two or more of the records have, by a key, in the words of the first. */
  const common = (entries: readonly (readonly [key: string, text: string, record: string])[]) => {
    const seen = new Map<string, { text: string; records: Set<string> }>();
    for (const [key, text, record] of entries) {
      const held = seen.get(key) ?? { text, records: new Set<string>() };
      held.records.add(record);
      seen.set(key, held);
    }
    return [...seen.values()].filter(({ records: by }) => by.size > 1).map(({ text }) => text);
  };
  const signers = new Map<string, string>();
  for (const item of signed) signers.set(item.sourceVersionId, item.authorId);
  const coauthors = common(
    state.authorships.flatMap((item) => {
      const signer = signers.get(item.sourceVersionId);
      const name = byId.get(item.authorId)?.displayName;
      if (signer === undefined || name === undefined || wanted.has(item.authorId)) return [];
      const { family, initials } = authorNameKey(name);
      return family === "" ? [] : [[`${family}/${initials[0] ?? ""}`, name, signer] as const];
    }),
  ).sort(byText);
  const affiliation = common(
    signed.flatMap((item) =>
      (item.affiliations ?? []).map(({ text }) => [fold(text), text, item.authorId] as const),
    ),
  )[0];
  return {
    names: names.sort((a, b) => b.references - a.references || byText(a.name, b.name)),
    references: worksOf(wanted),
    coauthors,
    sameOrcid:
      common(records.flatMap(({ id, orcids }) => orcids.map((o) => [o.value, "", id] as const)))
        .length > 0,
    sameOpenAlex:
      common(
        records.flatMap(({ id, providerIds = [] }) =>
          providerIds.map((one) => [one.value, "", id] as const),
        ),
      ).length > 0,
    ...(affiliation === undefined ? {} : { affiliation }),
  };
}

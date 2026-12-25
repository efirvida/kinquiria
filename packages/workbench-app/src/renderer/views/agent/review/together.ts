import type { Concern, Subject } from "./review-model";

const flat = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
/** The beginnings of the longer words of a title: enough to tell what it is about, in any language of the Latin script. */
const subjectOf = (title: string): ReadonlySet<string> =>
  new Set(
    (
      title
        .toLowerCase()
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .match(/\p{L}{5,}/gu) ?? []
    ).map((word) => word.slice(0, 6)),
  );

/**
 * The concerns that different reviewers raise about the same words of the work, and that share words of their titles, so
 * that they are shown and answered together. Nothing is joined in the review: each stays its reviewer's. A claim is one
 * sentence, which every concern points at, so there the titles have to share more.
 */
export function together<T extends Concern>(
  concerns: readonly T[],
  kind: Subject["kind"],
): readonly (readonly T[])[] {
  const shared = kind === "claim" ? 2 : 1;
  const alike = (a: Concern, b: Concern): boolean => {
    if (a.foundIn === undefined || a.foundIn !== b.foundIn || a.raisedBy === b.raisedBy)
      return false;
    const [one, other] = [flat(a.pointsAt.text), flat(b.pointsAt.text)];
    if (!one.includes(other) && !other.includes(one)) return false;
    const words = subjectOf(b.title);
    return [...subjectOf(a.title)].filter((word) => words.has(word)).length >= shared;
  };
  const groups: T[][] = [];
  for (const concern of concerns) {
    const group = groups.find((one) => one.some((member) => alike(member, concern)));
    if (group === undefined) groups.push([concern]);
    else group.push(concern);
  }
  return groups;
}

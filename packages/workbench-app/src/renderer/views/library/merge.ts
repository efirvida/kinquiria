/** Which references of a library may be the same work as one: what the Merge dialog offers first. */

const MANY = 5;

/** The words of a title that say something, without case and accents. */
const wordsOf = (title: string): ReadonlySet<string> =>
  new Set(
    title
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2),
  );

/** The family name of `Lovelace, Ada` or of `Ada Lovelace`. */
const family = (author: string | undefined): string =>
  (author?.includes(",") ? author.split(",")[0] : author?.trim().split(/\s+/).at(-1))
    ?.trim()
    .toLowerCase() ?? "";

/**
 * The rows most like a reference, the most alike first: by the words their titles share, then by the first author.
 * Of what a person searched for, every row stays (`searched`); otherwise the ones with nothing in common are left out.
 */
export function likeliest<
  T extends { readonly title: string; readonly firstAuthor?: string | undefined },
>(
  reference: { readonly title: string; readonly author?: string | undefined },
  rows: readonly T[],
  searched: boolean,
): (T & { readonly sameAuthor: boolean })[] {
  const mine = wordsOf(reference.title);
  const author = family(reference.author);
  return rows
    .map((row) => {
      const theirs = wordsOf(row.title);
      const shared = [...mine].filter((word) => theirs.has(word)).length;
      const sameAuthor = author !== "" && family(row.firstAuthor) === author;
      const of = new Set([...mine, ...theirs]).size;
      return {
        row: { ...row, sameAuthor },
        likeness: (of === 0 ? 0 : shared / of) + (sameAuthor ? 0.1 : 0),
      };
    })
    .filter(({ likeness }) => searched || likeness > 0.2)
    .sort((a, b) => b.likeness - a.likeness)
    .slice(0, MANY)
    .map(({ row }) => row);
}

/**
 * Works found by the words of a title (ADR-0010: a title match only proposes). Crossref is asked; what comes back is never
 * taken for the work by itself, so each caller asks the person.
 */
import type { HttpClient } from "@kinquiria/discovery";
import { recordInboxCandidates, titleKey } from "@kinquiria/library";
import { type LookupFields, lookupProviderList } from "./doi-lookup.js";

export type TitledWork = LookupFields & { readonly title: string; readonly doi: string };

export async function searchByTitle(
  title: string,
  firstAuthor: string | undefined,
  http: HttpClient,
): Promise<
  | { readonly status: "found"; readonly works: readonly TitledWork[] }
  | Exclude<Awaited<ReturnType<typeof lookupProviderList>>, { status: "found" }>
> {
  const url = new URL("https://api.crossref.org/works");
  url.searchParams.set("rows", "5");
  url.searchParams.set("query.bibliographic", [title, firstAuthor ?? ""].join(" ").trim());
  const answer = await lookupProviderList("crossref", url, http);
  if (answer.status !== "found") return answer;
  return {
    status: "found",
    works: answer.works.flatMap((work) =>
      work.title === undefined || work.doi === undefined
        ? []
        : [{ ...work, title: work.title, doi: work.doi.toLowerCase() }],
    ),
  };
}

/** How many works a person is asked to choose from, and how much of a title has to be the same for that. */
const CANDIDATES = 3;
const ALIKE = 0.6;

/** The share of words two titles have in common, from 0 to 1. */
export function titleLikeness(a: string, b: string): number {
  const words = (text: string) => new Set(titleKey(text).split(" ").filter(Boolean));
  const [mine, theirs] = [words(a), words(b)];
  if (mine.size + theirs.size === 0) return 0;
  return (2 * [...mine].filter((word) => theirs.has(word)).length) / (mine.size + theirs.size);
}

/** The works whose title is like this one, the most alike first. */
export const alike = (title: string, works: readonly TitledWork[]): readonly TitledWork[] =>
  works
    .map((work) => ({ work, share: titleLikeness(title, work.title) }))
    .filter(({ share }) => share >= ALIKE)
    .sort((a, b) => b.share - a.share)
    .slice(0, CANDIDATES)
    .map(({ work }) => work);

interface Named {
  readonly authors?: readonly string[];
  readonly year?: string | number | undefined;
}

/** The surname a name ends or starts with: "Okonkwo, C." and "Chidi Okonkwo" are one. */
const surname = (name: string) =>
  (name.includes(",") ? name.split(",")[0] : name.trim().split(/\s+/).at(-1))
    ?.normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();

/** What the work found says about the first author and the year of the reference: absent when one of them is silent. */
export function agreement(held: Named, work: Named): { author?: boolean; year?: boolean } {
  const [mine] = held.authors ?? [];
  const [theirs] = work.authors ?? [];
  return {
    ...(mine === undefined || theirs === undefined
      ? {}
      : { author: surname(mine) === surname(theirs) }),
    ...(held.year === undefined || work.year === undefined
      ? {}
      : { year: String(held.year) === String(work.year).slice(0, 4) }),
  };
}

/** One for each of the two that is the same, less one for each that is not. */
export const agreed = (held: Named, work: Named): number =>
  Object.values(agreement(held, work)).reduce((sum, same) => sum + (same ? 1 : -1), 0);

/**
 * Looks for the works a waiting document may be and keeps them as its question. Returns whether the source could be asked:
 * one that did not answer leaves the document as it was.
 */
export async function askWhichWork(
  workspace: string,
  id: string,
  title: string,
  firstAuthor: string | undefined,
  http: HttpClient,
  ts: string,
): Promise<"answered" | "no_grant" | "unreachable"> {
  const found = await searchByTitle(title, firstAuthor, http);
  if (found.status !== "found") return found.status;
  const works = alike(title, found.works);
  if (works.length > 0) recordInboxCandidates(workspace, id, works, "app:doi-lookup", ts);
  return "answered";
}

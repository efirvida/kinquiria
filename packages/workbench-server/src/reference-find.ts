/**
 * What finds one reference to add (the *Add a reference* dialog): a DOI, an arXiv number, an ISBN, a link that holds
 * one of them, or a title. The registries are asked; nothing is written. A title is taken only when the answer has that
 * title, so a near match is never offered as the work.
 */
import type { HttpClient } from "@kinquiria/discovery";
import { normalizeIdentifier, normalizeTitle, titleKey } from "@kinquiria/library";
import {
  type DoiLookup,
  type LookupFields,
  type LookupProvider,
  lookupDoiFields,
  lookupProviderList,
} from "./doi-lookup.js";

export type Sought =
  | { readonly kind: "doi"; readonly value: string }
  | { readonly kind: "isbn"; readonly value: string }
  | { readonly kind: "title"; readonly value: string };

/** Whether two titles are the same words. A title without Latin letters has no key and is compared as written. */
export const sameTitle = (a: string, b: string): boolean => {
  const written = (text: string) => normalizeTitle(text).toLowerCase();
  const key = titleKey(a);
  return written(a) === written(b) || (key !== "" && key === titleKey(b));
};

const DOI_IN = /10\.\d{4,9}\/[^\s"<>]+/i;
const ARXIV_IN = /(?:arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)|^)(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?$/i;

/** What the text is. An arXiv number is looked up by the DOI arXiv registers for it. */
export function readSought(text: string): Sought {
  const trimmed = text.trim();
  const doi = DOI_IN.exec(trimmed)?.[0].replace(/[.,;)]+$/, "");
  const normal = doi === undefined ? undefined : normalizeIdentifier("doi", doi);
  if (normal !== undefined) return { kind: "doi", value: normal.value };
  const arxiv = ARXIV_IN.exec(trimmed)?.[1];
  if (arxiv !== undefined) return { kind: "doi", value: `10.48550/arxiv.${arxiv}` };
  if (/^(?:isbn[:\s]*)?[\d\s-]{9,16}[\dx]$/i.test(trimmed)) {
    const isbn = normalizeIdentifier("isbn", trimmed.replace(/^isbn[:\s]*/i, ""));
    if (isbn !== undefined) return { kind: "isbn", value: isbn.value };
  }
  return { kind: "title", value: trimmed };
}

export type Found =
  | { readonly status: "found"; readonly provider: LookupProvider; readonly fields: LookupFields }
  | { readonly status: "nothing_found" }
  | Extract<DoiLookup, { status: "no_grant" }>
  | { readonly status: "unreachable"; readonly reason: string };

export async function findReference(sought: Sought, http: HttpClient): Promise<Found> {
  if (sought.kind === "doi") {
    const answer = await lookupDoiFields(sought.value, http);
    if (answer.status === "invalid") return { status: "nothing_found" };
    return answer.status === "found"
      ? {
          status: "found",
          provider: answer.provider,
          // The registry's record may leave out the DOI it was asked for.
          fields: { ...answer.fields, doi: answer.fields.doi ?? sought.value },
        }
      : answer;
  }
  const crossref = new URL("https://api.crossref.org/works");
  crossref.searchParams.set("rows", "5");
  if (sought.kind === "isbn") crossref.searchParams.set("filter", `isbn:${sought.value}`);
  else crossref.searchParams.set("query.bibliographic", sought.value);
  const answer = await lookupProviderList("crossref", crossref, http);
  if (answer.status !== "found") return answer;
  const fields =
    sought.kind === "isbn"
      ? answer.works[0]
      : answer.works.find(
          (work) => work.title !== undefined && sameTitle(work.title, sought.value),
        );
  return fields === undefined
    ? { status: "nothing_found" }
    : { status: "found", provider: "crossref", fields };
}

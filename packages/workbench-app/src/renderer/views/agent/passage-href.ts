import { HREF } from "../../route";
import { passageHash, readerHref } from "../reader/target";
import type { Citation } from "./types";

/**
 * Where `a.cite-n` and "Open source N at the passage" lead: the reader on that source, at the passage's page
 * (`&page=N`), with the passage's first words (`&q=…`) so the reader can show it (ADR-0029, amendment on the link).
 */
export function passageHref(citation: Citation): string {
  if (citation.kind !== "passage" || citation.qualifiedRef === undefined) return HREF.files;
  return sourceHref(citation.qualifiedRef, citation.page, citation.quote);
}

/** A source, at the page of a passage when it is known. */
export function sourceHref(ref: string, page?: number, quote?: string): string {
  const base = readerHref({ ref });
  return page === undefined ? base : passageHash(base, page, quote ?? "");
}

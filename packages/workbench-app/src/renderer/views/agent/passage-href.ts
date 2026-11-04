import { HREF } from "../../route";
import { readerHref } from "../reader/target";
import type { Citation } from "./types";

/** Where `a.cite-n` and "Open source N at the passage" lead: the reader on that source, at the passage's page. */
export function passageHref(citation: Citation): string {
  if (citation.kind !== "passage" || citation.qualifiedRef === undefined) return HREF.files;
  const base = readerHref({ ref: citation.qualifiedRef });
  return citation.page === undefined ? base : `${base}&page=${citation.page}`;
}

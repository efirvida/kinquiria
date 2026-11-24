import { HREF } from "../../route";
import { passageHash, readerHref } from "../reader/target";
import type { Citation } from "./types";

/**
 * Where `a.cite-n` and "Open source N at the passage" lead: the reader on that source, at the passage's page
 * (`&page=N`), with the passage's first words (`&q=…`) so the reader can show it (ADR-0029, amendment on the link).
 */
export function passageHref(citation: Citation): string {
  if (citation.kind !== "passage" || citation.qualifiedRef === undefined) return HREF.files;
  const base = readerHref({ ref: citation.qualifiedRef });
  if (citation.page === undefined) return base;
  return passageHash(base, citation.page, typeof citation.quote === "string" ? citation.quote : "");
}

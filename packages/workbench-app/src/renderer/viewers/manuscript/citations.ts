import { openCitation } from "@kinquiria/formats";

/**
 * Where a citation list opens (files-manuscript.html #complete): the grammar is the build's own (`@kinquiria/formats`,
 * ADR-0068 decision 3), so the editor completes exactly the commands the build reads.
 */
export const citeContext = openCitation;

/** What a library row says of a reference, as the server gives it (`library.sources`). */
export interface CitedRow {
  /** The key the server cites the reference by: the one the build resolves (M1 of Phase M). */
  readonly citeKey: string;
  readonly firstAuthor?: string | undefined;
  readonly year?: number | undefined;
  readonly title: string;
}

/** The surname of "Okonkwo, A." or "Ana Gómez": before the comma, or the last word. */
function surname(author: string): string {
  const [family, given] = author.split(",", 2);
  if (given !== undefined) return family ?? "";
  return author.trim().split(/\s+/).at(-1) ?? "";
}

export interface CiteOption {
  /** What choosing writes between the braces. */
  readonly key: string;
  /** A row of a `kq` list that cannot be inserted: drawn, not chosen. */
  readonly disabled?: boolean;
  /** "Okonkwo et al. · 2019" */
  readonly hint: string;
  /** Shown under the list for the row that is selected. */
  readonly title: string;
}

export function citeOption(row: CitedRow): CiteOption {
  const author = row.firstAuthor === undefined ? undefined : `${surname(row.firstAuthor)} et al.`;
  return {
    key: row.citeKey,
    hint: [author, row.year === undefined ? undefined : String(row.year)]
      .filter((part) => part !== undefined)
      .join(" · "),
    title: row.title,
  };
}

/** The cite commands of LaTeX, BibLaTeX and natbib, with an optional star and up to two optional arguments. */
const CITE =
  /\\(?:cite[a-zA-Z]*|parencite|textcite|autocite|footcite|smartcite|supercite)\*?(?:\s*\[[^\]]*\]){0,2}\s*\{([^{}]*)$/;

/**
 * Where a citation list opens (files-manuscript.html #complete): the text of the line before the caret ends inside the brace
 * of a cite command. `from` is where the key being typed starts in that text (after the last comma and the spaces after it),
 * `query` what has been typed of it. A closed brace, another command or a `%` comment keeps the list closed.
 */
export function citeContext(before: string): { from: number; query: string } | undefined {
  // A `%` that is not escaped starts a comment: nothing after it is LaTeX.
  for (let at = 0; at < before.length; at++) {
    if (before[at] === "\\") at++;
    else if (before[at] === "%") return undefined;
  }
  const found = CITE.exec(before);
  if (found === null) return undefined;
  const inside = found[1] ?? "";
  const start = before.length - inside.length;
  const typed = inside.slice(inside.lastIndexOf(",") + 1);
  const query = typed.trimStart();
  return { from: before.length - query.length, query: start >= 0 ? query : "" };
}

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
  readonly key: string;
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

/**
 * refs.bib is generated from the library, never typed — ARCHITECTURE.md §16.3.
 *
 * Entries are keyed by the stable internal source id, not by an import-scoped
 * citekey. Fields the library does not hold are reported, not invented.
 */
import { loadCatalogState } from "@gentle-science/library";

export interface BibProblem {
  readonly sourceId: string;
  readonly code: "source_unknown" | "missing_field";
  readonly detail: string;
}

export interface BibResult {
  readonly bib: string;
  readonly entries: ReadonlyMap<string, string>;
  readonly problems: readonly BibProblem[];
}

export interface BibDifference {
  readonly key: string;
  readonly kind: "missing" | "unexpected" | "modified";
}

export interface BibCheck {
  readonly ok: boolean;
  readonly differences: readonly BibDifference[];
}

const ENTRY_TYPE: Record<string, string> = {
  article: "article",
  book: "book",
  chapter: "incollection",
};

function bibEscape(value: string): string {
  return value.replace(/[\\{}&%$#_]/g, (c) => (c === "\\" ? "\\textbackslash{}" : `\\${c}`));
}

export function generateBib(libraryRoot: string, sourceIds: readonly string[]): BibResult {
  const { state } = loadCatalogState(libraryRoot);
  const problems: BibProblem[] = [];
  const entries = new Map<string, string>();

  for (const id of [...new Set(sourceIds)].sort()) {
    const source = state.sources.find((s) => s.id === id);
    if (!source) {
      problems.push({
        sourceId: id,
        code: "source_unknown",
        detail: "no such source in the library",
      });
      continue;
    }
    const versions = state.versions.filter((v) => v.sourceId === id);
    // Prefer the published form; fall back to the first version by id.
    const version = versions.find((v) => v.versionKind === "publication") ?? versions[0];
    const authors = state.authorships
      .filter((a) => a.sourceVersionId === version?.id)
      .sort((a, b) => a.position - b.position)
      .map((a) => state.authors.find((x) => x.id === a.authorId))
      .filter((a): a is NonNullable<typeof a> => a !== undefined)
      .map((a) =>
        a.familyName && a.givenName ? `${a.familyName}, ${a.givenName}` : a.displayName,
      );
    const year = version?.issued?.match(/^\d{4}/)?.[0];
    const doi = source.externalIds.find((e) => e.scheme === "doi")?.value;
    const arxiv = source.externalIds.find((e) => e.scheme === "arxiv")?.value;

    const missing = [
      ...(authors.length === 0 ? ["author"] : []),
      ...(year === undefined ? ["year"] : []),
    ];
    if (missing.length > 0) {
      problems.push({
        sourceId: id,
        code: "missing_field",
        detail: `no ${missing.join(", ")} in the library`,
      });
    }

    const type =
      source.workKind === "preprint" || arxiv
        ? "misc"
        : (ENTRY_TYPE[source.workKind ?? ""] ?? "misc");
    const fields: [string, string][] = [
      ...(authors.length > 0
        ? ([["author", authors.map(bibEscape).join(" and ")]] as [string, string][])
        : []),
      ["title", bibEscape(source.title)],
      ...(year ? ([["year", year]] as [string, string][]) : []),
      ...(doi ? ([["doi", doi]] as [string, string][]) : []),
      ...(arxiv
        ? ([
            ["eprint", arxiv],
            ["archivePrefix", "arXiv"],
          ] as [string, string][])
        : []),
    ];
    entries.set(
      id,
      `@${type}{${id},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(",\n")}\n}\n`,
    );
  }
  return { bib: [...entries.values()].join("\n"), entries, problems };
}

function parseEntries(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const starts = [...text.matchAll(/^@\w+\{([^,\s]+),/gm)];
  starts.forEach((m, i) => {
    const end = starts[i + 1]?.index ?? text.length;
    out.set(m[1] as string, text.slice(m.index ?? 0, end).trim());
  });
  return out;
}

/** bib.check: the file must equal what the library generates. Hand edits are findings. */
export function checkBib(
  libraryRoot: string,
  sourceIds: readonly string[],
  existing: string,
): BibCheck {
  const expected = generateBib(libraryRoot, sourceIds).entries;
  const actual = parseEntries(existing);
  const differences: BibDifference[] = [];
  for (const [key, entry] of expected) {
    const have = actual.get(key);
    if (have === undefined) differences.push({ key, kind: "missing" });
    else if (have !== entry.trim()) differences.push({ key, kind: "modified" });
  }
  for (const key of actual.keys()) {
    if (!expected.has(key)) differences.push({ key, kind: "unexpected" });
  }
  return { ok: differences.length === 0, differences };
}

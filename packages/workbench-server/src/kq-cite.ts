/**
 * Source passages (ADR-0068 decision 5; M4f of Phase M). `\kqcite[note]{R-…}` names a `source-passage` reference of a
 * library source and expands to `\cite[note]{key}`, with the citation name the project gave the source
 * (`citation-keys.ts`), so that the source lands in the generated `refs.bib` like any `\cite`. The note is the macro's
 * optional argument; without one it is `p.~N`, N being the number that the page prints of itself (`printed-pages.ts`).
 *
 * The locator has the place of the page in the PDF (ADR-0006), which is another number. It is the one printed only when the
 * PDF does not say what its pages print; a page that has no number of the work, as the cover of a repository, is cited with
 * no note. So is a locator with no PDF page (a text line, a CSV row). The person overrides it with the optional argument. The
 * quote of the locator is not printed.
 *
 * A passage of a project file has no citation name: the mark, as the record says, and nothing more.
 */
import { isReferenceId, pdfPageOf, type Reference } from "@kinquiria/core";
import type { Citable } from "./bibliography.js";
import { collectCitations } from "./citations-scan.js";
import type { Resolution, Resolvers } from "./kq-preprocess.js";
import type { ReferenceIndex } from "./reference-index.js";

type Passage = Reference & { type: "source-passage" };

/** A name every BibTeX and BibLaTeX tool takes, and TeX takes inside a macro body unharmed. */
const SAFE_NAME = /^[A-Za-z0-9_:.+/-]+$/;

/** The citation name of a library source, when the project's libraries have that source. */
function keyOf(source: string | undefined, citable: Citable): string | undefined {
  if (source === undefined) return undefined;
  const held = citable.keys[source];
  return held !== undefined && citable.where.has(source) ? held.key : undefined;
}

/** The words of the refusals of a passage that has no citation name, as the build prints them. */
export const FILE_PASSAGE =
  "a passage of a project file has no citation key: its words can go in as a note";
export const SOURCE_UNKNOWN = "the source of the passage is not in the project's libraries";
export const NAME_UNSAFE = "the source's citation name has a character a macro cannot hold";

/** The citation name of a passage, or the build's reason it has none: the one check, for the build and for the picker. */
export function passageName(
  reference: Passage,
  citable: Citable,
): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly reason: string } {
  if (reference.anchor.target.file) return { ok: false, reason: FILE_PASSAGE };
  return sourceName(reference.anchor.target.source, citable);
}

/** The same for a source of the library. */
export function sourceName(
  source: string | undefined,
  citable: Citable,
): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly reason: string } {
  const name = keyOf(source, citable);
  if (name === undefined) return { ok: false, reason: SOURCE_UNKNOWN };
  if (!SAFE_NAME.test(name)) return { ok: false, reason: NAME_UNSAFE };
  return { ok: true, name };
}

/** What the page of a passage prints as its number: `null` for none of the work, and nothing when it is not known. */
export type PrintedPageOf = (reference: Passage) => Promise<string | null | undefined>;

export function citeResolvers(
  citable: () => Citable,
  printedPageOf: PrintedPageOf = async () => undefined,
): Resolvers {
  return {
    async cite(reference: Passage, id: string): Promise<Resolution> {
      const found = passageName(reference, citable());
      if (!found.ok) return found;
      const name = found.name;
      const page = pdfPageOf(reference.anchor.locator.selectors);
      const printed = page === undefined ? null : await printedPageOf(reference);
      const locator = printed === null ? "" : `p.~${printed ?? page}`;
      return {
        ok: true,
        comment: `${id}: ${reference.anchor.target.source}${page === undefined ? "" : `, PDF page ${page}`}`,
        body: `\\kq@cite{#1}{${locator}}{${name}}`,
        plain: (note) => {
          const said = note?.trim() ? note : locator;
          return said === "" ? `\\cite{${name}}` : `\\cite[${said}]{${name}}`;
        },
      };
    },
  };
}

/**
 * The citation names of the sources the manuscript's `\kqcite` references are of, for the bibliography to hold: the
 * passages the project's references describe, and whose sources the libraries have. A passage that cannot be resolved is
 * left to the preprocessor, which names it.
 */
export async function passageNames(options: {
  readonly projectDir: string;
  readonly manuscript: string;
  readonly references: ReferenceIndex;
  readonly citable: () => Citable;
}): Promise<string[]> {
  const found = await collectCitations(options.projectDir, options.manuscript);
  const uses = found.macros.filter((use) => use.macro === "kqcite" && isReferenceId(use.argument));
  if (uses.length === 0) return [];
  const citable = options.citable();
  const names: string[] = [];
  for (const use of uses) {
    const reference = options.references(use.argument);
    if (reference?.type !== "source-passage") continue;
    const name = keyOf(reference.anchor.target.source, citable);
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}

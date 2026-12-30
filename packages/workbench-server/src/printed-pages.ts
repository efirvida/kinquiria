/**
 * The page that a passage is cited with: the one its PDF prints, which is seldom the place of the page in the file (ADR-0068).
 * What a PDF says of its pages is kept on this computer by the hash of its bytes, so a build does not read it again.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pdfPageOf, type Reference } from "@kinquiria/core";
import { writeWholeAsync } from "@kinquiria/core/write-file";
import { firstPageOf, printedPages } from "@kinquiria/harness";
import { assetPath, parseQualifiedRef } from "@kinquiria/library";

/** Changes when what is read in the same bytes changes. */
const FORM = "1";
const HASH = /^sha256:([0-9a-f]{64})$/;
type Kept = Record<string, string | null>;

export function createPrintedPages(options: {
  readonly folder: string;
  /** The folder of a library; throws when it is not there. */
  target(libraryId: string): { root: string };
  /** The pages of the work, as its reference says ("1234–1245"). */
  pagesOf(qualifiedRef: string): string | undefined;
}) {
  /** Of one PDF, one reading after another: two passages of a page read it once. */
  const turns = new Map<string, Promise<unknown>>();

  async function read(hex: string, source: string, page: number) {
    const first = firstPageOf(options.pagesOf(source));
    const file = join(options.folder, `${hex}.pages.${FORM}.json`);
    const name = first === undefined ? String(page) : `${page}/${first}`;
    let kept: Kept = {};
    try {
      kept = JSON.parse(await readFile(file, "utf8")) as Kept;
    } catch {
      // Not read yet, or a copy that is broken: the PDF says it.
    }
    if (Object.hasOwn(kept, name)) return kept[name] ?? null;
    const { root } = options.target(parseQualifiedRef(source).libraryId);
    const bytes = await readFile(assetPath(root, `sha256:${hex}`));
    const found = (await printedPages(bytes, [page], first)).get(page);
    if (found !== undefined)
      await writeWholeAsync(file, JSON.stringify({ ...kept, [name]: found })).catch(
        () => undefined,
      );
    return found;
  }

  /** `null`: the page has no number of the work. Nothing: the PDF does not say it, or it is not here. */
  return async (
    reference: Reference & { type: "source-passage" },
  ): Promise<string | null | undefined> => {
    const { target, locator } = reference.anchor;
    const hex = HASH.exec(locator.assetId)?.[1];
    const page = pdfPageOf(locator.selectors);
    if (hex === undefined || page === undefined || target.source === undefined) return undefined;
    const { source } = target;
    const mine = (turns.get(hex) ?? Promise.resolve()).then(() =>
      read(hex, source, page).catch(() => undefined),
    );
    turns.set(hex, mine);
    const found = await mine;
    if (turns.get(hex) === mine) turns.delete(hex);
    return found;
  };
}

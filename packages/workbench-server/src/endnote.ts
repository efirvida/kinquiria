/** Bringing a library of EndNote to Documents to review (ADR-0005, note of 2026-12-29). EndNote's files are only read. */
import { type BroughtService, NOTHING } from "./brought.js";
import { type EndnoteReference, endnoteCsl, endnotePdfs, readEndnote } from "./endnote-library.js";
import { domainAsync } from "./errors.js";
import type { Methods } from "./methods.js";
import { type Bringing, bringReferences, type Hold } from "./reference-import.js";

type Look = Methods["library.endnote.look"];
type Read = Methods["library.endnote.read"];

export function createEndnote(options: {
  readonly hold: Hold;
  readonly keep: BroughtService["keep"];
  readonly bringing: Bringing;
}) {
  return {
    look: ({ path }: Look["params"]): Promise<Look["result"]> =>
      domainAsync(async () => {
        const { name, references, pdfs } = await readEndnote(path);
        const withPdf = references.filter(({ pdf }) => pdf !== undefined).length;
        return {
          name,
          references: references.length,
          pdfs: pdfs === undefined ? 0 : withPdf,
          pdfsAway: pdfs === undefined ? withPdf : 0,
          notes: references.filter(({ notes }) => notes !== "").length,
        };
      }),
    read: ({ path, libraryId, pdfs, notes }: Read["params"]): Promise<Read["result"]> =>
      domainAsync(() =>
        options.bringing.begin(async (going) => {
          const library = await readEndnote(path);
          return bringReferences<EndnoteReference>({
            items: library.references,
            source: `EndNote, ${library.name}`,
            libraryId,
            hold: options.hold,
            keep: options.keep,
            going,
            ...(notes
              ? {
                  withIt: (one: EndnoteReference) =>
                    one.notes === ""
                      ? NOTHING
                      : {
                          ...NOTHING,
                          notes: [
                            { key: `endnote ${library.name} ${one.id}`, text: one.notes, tags: [] },
                          ],
                        },
                }
              : {}),
            cslOf: endnoteCsl,
            pdfsOf: async (some) => (pdfs ? endnotePdfs(library, some) : new Map()),
          });
        }),
      ),
  };
}

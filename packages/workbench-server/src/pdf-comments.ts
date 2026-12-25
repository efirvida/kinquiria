/**
 * The notes of a PDF that came back as comments on the manuscript (ADR-0086 decision 11). Each goes to its passage of the
 * source; one that cannot be placed keeps its page. The file says who wrote them: its names are of guests, and are made to be
 * names. The same note read again has the same id, so a file opened twice adds nothing.
 */
import { createHash } from "node:crypto";
import { anchorOf, passagesIn } from "@kinquiria/formats";
import { type PdfNote, readPdfNotes } from "@kinquiria/harness";
import { MethodError } from "./errors.js";
import { isName, MAX_NAME } from "./person.js";
import type { PrintedPlace, SharedComment } from "./review-file.js";

export interface PdfComment extends SharedComment {
  readonly printed: PrintedPlace;
}

/** The most of one note that is kept. */
const MAX_TEXT = 20_000;
/** A note that does not say who wrote it. */
const NOBODY = "Reviewer";

function nameOf(author: string): string {
  const name = author
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ")
    .trim()
    .slice(0, MAX_NAME)
    .trim();
  return name !== "" && isName(name) ? name : NOBODY;
}
/** Text of somebody else: what is not seen is taken out, and lines stay. */
const textOf = (text: string): string =>
  text
    .replace(/[^\P{C}\n\t]/gu, "")
    .trim()
    .slice(0, MAX_TEXT);
const idOf = (kind: "C" | "A", ...parts: readonly unknown[]): string => {
  const hash = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${kind}-${[8, 4, 4, 4, 12]
    .map((size, i, all) => {
      const from = all.slice(0, i).reduce((sum, one) => sum + one, 0);
      return hash.slice(from, from + size);
    })
    .join("-")}`;
};

/** `texts`: the files of the manuscript, its main one first; `now`: for notes that do not say when. */
export async function commentsOfPdf(
  bytes: Uint8Array,
  texts: readonly { readonly path: string; readonly text: string }[],
  now: string,
): Promise<PdfComment[]> {
  let notes: PdfNote[];
  try {
    notes = await readPdfNotes(bytes);
  } catch (error) {
    throw new MethodError(
      "rejected",
      `the PDF could not be read: ${(error as Error).message.replace(/^the PDF /, "it ")}`,
    );
  }
  const find = passagesIn(texts.map(({ text }) => text));
  const made = new Map<string, PdfComment>();
  for (const note of notes) {
    const { page, on, mark, passage } = note;
    const name = nameOf(note.author);
    const text = textOf(note.text);
    const at = note.at ?? now;
    const place = passage && find(passage);
    const source = texts[place?.text ?? 0];
    if (source === undefined) continue;
    const printed = passage?.words.join(" ") ?? "";
    const anchor =
      place === undefined
        ? { exact: "", prefix: "", suffix: "", start: 0 }
        : anchorOf(source.text, place.from, place.to);
    const id = idOf("C", page, name, note.at ?? "", mark, text, printed);
    made.set(id, {
      id,
      name,
      at,
      path: source.path,
      about: "comment",
      words: place === undefined ? printed : anchor.exact,
      text,
      anchor,
      answers: note.answers.flatMap((one) => {
        const words = textOf(one.text);
        const by = nameOf(one.author);
        return words === ""
          ? []
          : [
              {
                id: idOf("A", id, by, one.at ?? "", words),
                name: by,
                at: one.at ?? at,
                text: words,
              },
            ];
      }),
      printed: {
        page,
        ...(on === undefined ? {} : { on }),
        ...(mark === "strike" ? { struck: true as const } : {}),
      },
    });
  }
  return [...made.values()];
}

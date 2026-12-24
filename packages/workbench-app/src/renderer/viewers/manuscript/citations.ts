import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";

/** What a library row says of a reference, as the server gives it (`library.sources`). */
export interface CitedRow {
  /** The key the server cites the reference by: the one the build resolves (M1 of Phase M). */
  readonly citeKey: string;
  readonly firstAuthor?: string | undefined;
  readonly authorCount?: number | undefined;
  readonly year?: number | undefined;
  readonly title: string;
  readonly retraction?: "reported" | "retracted" | undefined;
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
  /** What it is called, for the pointer. */
  readonly title?: string;
}

/** "Okonkwo et al.", or "Haverkamp" when nobody else signs it. */
export const authorOf = (row: Pick<CitedRow, "firstAuthor" | "authorCount">): string | undefined =>
  row.firstAuthor === undefined
    ? undefined
    : `${surname(row.firstAuthor)}${row.authorCount === 1 ? "" : " et al."}`;

export const citeOption = (row: CitedRow): CiteOption => ({
  key: row.citeKey,
  title: row.title,
  hint: [
    authorOf(row),
    row.year === undefined ? undefined : String(row.year),
    row.retraction === undefined
      ? undefined
      : row.retraction === "retracted"
        ? i18n._(msg`Retracted`)
        : i18n._(msg`Retraction reported`),
  ]
    .filter((part) => part !== undefined)
    .join(" · "),
});

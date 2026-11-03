import { Icon } from "../../ui/Icon";
import { when, whoIs } from "./outcomes";
import type { SourceDetail } from "./types";

/** What a person typed over a source's title or DOI, and was never looked up (the server's `typed`). */
export type Typed = NonNullable<SourceDetail["metadata"]["typed"]>;

const FIELD_WORDS: Record<Typed["fields"][number], string> = {
  title: "title",
  authors: "authors",
  year: "year",
  container: "journal",
  volume: "volume",
  pages: "pages",
  publisher: "publisher",
  doi: "DOI",
  isbn: "ISBN",
  issn: "ISSN",
  url: "URL",
  abstract: "abstract",
  keywords: "keywords",
  entryType: "type",
};

/** "the DOI was not looked up", "the DOI and title were not looked up". */
function notLookedUp(typed: Typed): string {
  const fields = typed.fields.map((field) => FIELD_WORDS[field]);
  return `${fields.join(" and ")} ${fields.length > 1 ? "were" : "was"} not looked up`;
}

/**
 * The mark of a value a person typed (`.chip.typed-chip`, mockup.css): the pencil and *Typed by you*. `icon`
 * draws the pencil alone for a table cell, with the words as its name and tooltip; `suffix` follows the words
 * where a view says more (the import review adds ` · not resolved`).
 */
export function TypedChip({
  typed,
  icon = false,
  suffix = "",
}: {
  typed: Typed;
  icon?: boolean;
  suffix?: string;
}) {
  const words = `Typed by ${whoIs(typed.actor)}`;
  return icon ? (
    <span
      className="chip typed-chip chip-icon"
      role="img"
      aria-label={words}
      title={`${words}: the ${notLookedUp(typed)}.`}
    >
      <Icon name="pencil" />
    </span>
  ) : (
    <span className="chip typed-chip">
      <Icon name="pencil" />
      {words}
      {suffix}
    </span>
  );
}

/** The line under the fields of a reference that carries the mark (`p.note-caption`). */
export const typedCaption = (typed: Typed): string =>
  `Typed by ${whoIs(typed.actor)} on ${when(typed.ts).slice(0, 10)}. Nothing was looked up.`;

import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { ReaderTarget } from "../reader/target";
import type { InboxRow } from "./types";

/*
 * Taking a reference out of sight (ADR-0058; docs/design/mockups/remove-dialogs.js, library.html `#ref-remove`, imports-inbox.html).
 * The words of the notice after Exclude, of the two confirmations and of a refusal, and where a waiting document's PDF is
 * opened. Pure, so the copy is tested without a browser.
 */

export type Dependants = Methods["library.source.exclude"]["result"]["dependants"];

/** The reason beside a Remove… button of a read-only library, as the Edit metadata one gives its own. */
export const READ_ONLY_REMOVE_REASON = "Read-only library: nothing can be removed from it";
/** The reason a row without a PDF gives for its disabled Open PDF button. */
export const NO_PDF_REASON = "No PDF is attached";
/** The title of that disabled button (imports-inbox.html `.inbox-open`). */
export const NO_PDF_TITLE = "Open PDF: no PDF is attached";

export const EXCLUDED_NOTICE = "Excluded. It is waiting in Documents to review.";
export const DELETED_NOTICE = "Deleted. Your notes and annotations stay in the project.";
export const NOTES_STAY = "Your notes and annotations stay in the project.";

/** What rests on an excluded reference, one line per kind that is not empty. */
export function dependantsLines(dependants: Dependants): string[] {
  const lines: string[] = [];
  if (dependants.claims.length > 0) lines.push(`Claims: ${dependants.claims.join(", ")}`);
  if (dependants.artifacts.length > 0) lines.push(`Artifacts: ${dependants.artifacts.join(", ")}`);
  if (dependants.questions.length > 0) lines.push(`Questions: ${dependants.questions.join(", ")}`);
  if (dependants.evidenceLinks.length > 0)
    lines.push(`Evidence links: ${dependants.evidenceLinks.join(", ")}`);
  if (dependants.notes.length > 0) lines.push(`Notes: ${dependants.notes.length}`);
  return lines;
}

/** The notice after Exclude: where the reference went, and what still rests on it. */
export function excludedNotice(dependants: Dependants): {
  text: string;
  heading?: string;
  lines: string[];
} {
  const lines = dependantsLines(dependants);
  return lines.length === 0
    ? { text: EXCLUDED_NOTICE, lines }
    : { text: EXCLUDED_NOTICE, heading: "These rest on it and stay as they are:", lines };
}

export const restoredNotice = (libraryName: string): string => `Back in ${libraryName}.`;

export type Act = "delete" | "discard";

export interface ConfirmCopy {
  readonly heading: string;
  /** The line under the heading; `name` is shown in bold and `library` (when there is one) in bold. */
  readonly lead: string;
  readonly name: string;
  readonly tail: string;
  readonly goes: string;
  readonly stays: string;
  readonly confirm: string;
}

/** The confirmation of Delete (a library reference) and of Discard (a waiting document). */
export function confirmCopy(input: {
  act: Act;
  title: string;
  /** The library a reference is deleted from. */
  libraryName?: string;
  /** The waiting document holds a PDF copy; a bibliography entry does not. */
  hasPdf?: boolean;
  /** The name of the library an excluded document came from. */
  excludedFrom?: string;
}): ConfirmCopy {
  if (input.act === "delete")
    return {
      heading: "Delete this reference?",
      lead: "Delete",
      name: input.title,
      tail: input.libraryName === undefined ? "?" : ` from ${input.libraryName}?`,
      goes: "The reference leaves the library for good, and its PDF copy is removed.",
      stays: NOTES_STAY,
      confirm: "Delete",
    };
  const goes =
    input.hasPdf === false
      ? "The document leaves Documents to review. The .bib file is not changed."
      : "The document leaves Documents to review, and the PDF copy kept for it is removed.";
  return {
    heading: "Discard this document?",
    lead: "Discard",
    name: input.title,
    tail: "?",
    goes:
      input.excludedFrom === undefined
        ? goes
        : `${goes} It was excluded from ${input.excludedFrom}, so it is deleted from there too.`,
    stays: NOTES_STAY,
    confirm: "Discard",
  };
}

const PAST = {
  delete: "deleted",
  discard: "discarded",
  exclude: "excluded",
  restore: "restored",
} as const;

/**
 * A refusal in words. `message` is the server's, with its code removed: it names the claims or the identifier. A reference
 * that claims or evidence rest on says what to do about it.
 */
export function refusalText(
  act: keyof typeof PAST,
  code: string | undefined,
  message: string,
): string {
  const lead = `Not ${PAST[act]}.`;
  const text = message.trim().replace(/[.]*$/, ".");
  if (code === "has_dependants" && (act === "delete" || act === "discard"))
    return `${lead} ${text} Retract it in the ledger and settle them first, or exclude it instead.`;
  return `${lead} ${text}`;
}

/** A waiting document of a PDF has its copy stored by the project; the reader opens it by the path `inbox:<id>`. */
export const hasPdfCopy = (row: Pick<InboxRow, "format">): boolean => row.format === "pdf";

export function inboxReaderTarget(row: Pick<InboxRow, "id" | "format">): ReaderTarget | undefined {
  return hasPdfCopy(row) ? { path: `inbox:${row.id}` } : undefined;
}

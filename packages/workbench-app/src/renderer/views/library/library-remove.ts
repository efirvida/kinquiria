import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { ReaderTarget } from "../../pdf/target";
import type { InboxRow } from "./types";

/*
 * Taking a reference out of sight (ADR-0058; docs/design/mockups/remove-dialogs.js, library.html `#ref-remove`, imports-inbox.html).
 * The words of the notice after Exclude, of the two confirmations and of a refusal, and where a waiting document's PDF is
 * opened. Pure, so the copy is tested without a browser.
 */

export type Dependants = Methods["library.source.exclude"]["result"]["dependants"];

export const deletedNotice = (): string =>
  i18n._(msg`Deleted. Your notes and annotations stay in the project.`);
const notesStay = (): string => i18n._(msg`Your notes and annotations stay in the project.`);

/** What rests on an excluded reference, one line per kind that is not empty. */
export function dependantsLines(dependants: Dependants): string[] {
  const claims = dependants.claims.join(", ");
  const artifacts = dependants.artifacts.join(", ");
  const questions = dependants.questions.join(", ");
  const links = dependants.evidenceLinks.join(", ");
  const notes = dependants.notes.length;
  const lines: string[] = [];
  if (claims !== "") lines.push(i18n._(msg`Claims: ${{ claims }}`));
  if (artifacts !== "") lines.push(i18n._(msg`Artifacts: ${{ artifacts }}`));
  if (questions !== "") lines.push(i18n._(msg`Questions: ${{ questions }}`));
  if (links !== "") lines.push(i18n._(msg`Evidence links: ${{ links }}`));
  if (notes > 0) lines.push(i18n._(msg`Notes: ${{ notes }}`));
  return lines;
}

/** The notice after Exclude: where the reference went, and what still rests on it. */
export function excludedNotice(dependants: Dependants): {
  text: string;
  heading?: string;
  lines: string[];
} {
  const lines = dependantsLines(dependants);
  const text = i18n._(msg`Excluded. It is waiting in Documents to review.`);
  return lines.length === 0
    ? { text, lines }
    : { text, heading: i18n._(msg`These rest on it and stay as they are:`), lines };
}

export const restoredNotice = (libraryName: string): string =>
  i18n._(msg`Back in ${{ libraryName }}.`);

export type Act = "delete" | "discard";

export interface ConfirmCopy {
  readonly heading: string;
  readonly goes: string;
  readonly stays: string;
  readonly confirm: string;
}

/** The confirmation of Delete (a library reference) and of Discard (a waiting document): what goes and what stays. */
export function confirmCopy(input: {
  act: Act;
  /** Several are deleted or discarded together. */
  many?: boolean;
  /** The waiting document holds a PDF copy; a bibliography entry does not. */
  hasPdf?: boolean;
  /** The name of the library an excluded document came from. */
  excludedFrom?: string;
}): ConfirmCopy {
  if (input.act === "delete")
    return {
      heading:
        input.many === true
          ? i18n._(msg`Delete these references?`)
          : i18n._(msg`Delete this reference?`),
      goes:
        input.many === true
          ? i18n._(
              msg`The references leave the library for good, and their PDF copies are removed.`,
            )
          : i18n._(msg`The reference leaves the library for good, and its PDF copy is removed.`),
      stays: notesStay(),
      confirm: i18n._(msg`Delete`),
    };
  if (input.many === true)
    return {
      heading: i18n._(msg`Discard these documents?`),
      goes: [
        i18n._(
          msg`The documents leave Documents to review, and the PDF copies kept for them are removed.`,
        ),
        ...(input.excludedFrom === undefined
          ? []
          : [i18n._(msg`Those that were excluded from a library are deleted from there too.`)]),
      ].join(" "),
      stays: notesStay(),
      confirm: i18n._(msg`Discard`),
    };
  const goes =
    input.hasPdf === false
      ? i18n._(msg`The document leaves Documents to review. The .bib file is not changed.`)
      : i18n._(
          msg`The document leaves Documents to review, and the PDF copy kept for it is removed.`,
        );
  const library = input.excludedFrom ?? "";
  return {
    heading: i18n._(msg`Discard this document?`),
    goes:
      library === ""
        ? goes
        : `${goes} ${i18n._(msg`It was excluded from ${{ library }}, so it is deleted from there too.`)}`,
    stays: notesStay(),
    confirm: i18n._(msg`Discard`),
  };
}

const LEAD = {
  delete: () => i18n._(msg`Not deleted.`),
  discard: () => i18n._(msg`Not discarded.`),
  exclude: () => i18n._(msg`Not excluded.`),
  restore: () => i18n._(msg`Not restored.`),
} as const;

/**
 * A refusal in words. `message` is the server's, with its code removed: it names the claims or the identifier. A reference
 * that claims or evidence rest on says what to do about it.
 */
export function refusalText(
  act: keyof typeof LEAD,
  code: string | undefined,
  message: string,
): string {
  const text = `${LEAD[act]()} ${message.trim().replace(/[.]*$/, ".")}`;
  return code === "has_dependants" && (act === "delete" || act === "discard")
    ? `${text} ${i18n._(msg`Retract it in the ledger and settle them first, or exclude it instead.`)}`
    : text;
}

/** A waiting document of a PDF has its copy stored by the project; the reader opens it by the path `inbox:<id>`. */
export const hasPdfCopy = (row: Pick<InboxRow, "hasPdf">): boolean => row.hasPdf === true;

export function inboxReaderTarget(row: Pick<InboxRow, "id" | "hasPdf">): ReaderTarget | undefined {
  return hasPdfCopy(row) ? { path: `inbox:${row.id}` } : undefined;
}

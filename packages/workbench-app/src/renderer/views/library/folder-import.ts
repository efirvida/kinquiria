import type { FolderImportTask } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { IconName } from "../../ui/Icon";
import type { Tone } from "../../ui/StatusLabel";
import { documentMeta, readiness, stateOf } from "./library-import.ts";
import type { InboxRow } from "./types";

/*
 * What a folder import brought, file by file (docs/design/mockups/folder-import.html). Pure, so the words and the rules
 * are tested without a browser.
 */

export type ImportedFile = NonNullable<FolderImportTask["result"]>["files"][number];
/** The groups the result is filtered by. */
export type FileGroup = "ready" | "confirm" | "incomplete" | "failed" | "known";

export interface FileRow {
  readonly file: ImportedFile;
  /** The document the file waits as, while it waits. */
  readonly document: InboxRow | undefined;
  /** None: its document was discarded since. */
  readonly group: FileGroup | undefined;
  readonly label: string;
  readonly icon: IconName;
  readonly tone: Tone;
  readonly meta: string;
}

const worksCould = (count: number): string =>
  count === 1
    ? i18n._(msg`1 work could be this file`)
    : i18n._(msg`${{ count }} works could be this file`);

/** Why a file was not read, as the import says it, in the words of a person; `again` when it is worth trying again. */
export function whyNotRead(reason: string): { readonly text: string; readonly again: boolean } {
  if (reason === "not a PDF")
    return {
      text: i18n._(
        msg`This file is not a PDF, though its name says so. Check it in its folder, or leave it out.`,
      ),
      again: false,
    };
  if (reason === "PDF exceeds asset byte limit")
    return {
      text: i18n._(msg`The PDF is too large: a library takes files of up to 200 MB.`),
      again: false,
    };
  return { text: reason, again: true };
}

/** One file of a result as it stands now: what happened to it, and what its document still needs. */
export function fileRow(
  file: ImportedFile,
  /** The document it waits as; none when it was discarded, or the file made none. */
  found: InboxRow | undefined,
  library: { readonly importedTo: string; name(id: string): string },
): FileRow {
  if (file.status === "failed")
    return {
      file,
      document: undefined,
      group: "failed",
      label: i18n._(msg`Not read`),
      icon: "x-circle",
      tone: "error",
      meta: whyNotRead(file.reason).text,
    };
  const held = file.status === "skipped_known" ? library.importedTo : found?.promotedTo?.libraryId;
  if (held !== undefined) {
    const name = library.name(held);
    return {
      file,
      document: undefined,
      group: "known",
      label: i18n._(msg`Already in a library`),
      icon: "library",
      tone: "off",
      meta: i18n._(msg`The same file is in ${{ name }}`),
    };
  }
  if (found === undefined)
    return {
      file,
      document: undefined,
      group: undefined,
      label: i18n._(msg`Discarded`),
      icon: "trash",
      tone: "off",
      meta: i18n._(msg`Its document was discarded`),
    };
  const { label, icon, tone, why } = stateOf(found, library.name);
  if (found.heldBy === undefined && found.candidates !== undefined)
    return {
      file,
      document: found,
      group: "confirm",
      label: i18n._(msg`To confirm`),
      icon,
      tone,
      meta: worksCould(found.candidates.length),
    };
  return {
    file,
    document: found,
    group: readiness(found),
    label,
    icon,
    tone,
    meta: `${documentMeta(found)} · ${why}`,
  };
}

/** How many files the result holds of each group. */
export function groupCounts(rows: readonly FileRow[]): Readonly<Record<FileGroup, number>> {
  const of = (group: FileGroup) => rows.filter((row) => row.group === group).length;
  return {
    ready: of("ready"),
    confirm: of("confirm"),
    incomplete: of("incomplete"),
    failed: of("failed"),
    known: of("known"),
  };
}

const DOI = /^(doi:|https?:\/\/(dx\.)?doi\.org\/)?10\./i;
const WHOLE_DOI = /^10\.\d{4,9}\/\S+$/;

/** What a person typed to say which work a file is: a DOI, a title, or why it is neither. */
export function identification(
  typed: string,
): { readonly doi: string } | { readonly title: string } | { readonly wrong: string } {
  const text = typed.trim();
  if (text === "") return { wrong: i18n._(msg`Type a DOI or a title.`) };
  if (!DOI.test(text)) return { title: text };
  const doi = text.replace(/^(doi:|https?:\/\/(dx\.)?doi\.org\/)/i, "").trim();
  return WHOLE_DOI.test(doi)
    ? { doi }
    : { wrong: i18n._(msg`This is not a full DOI. A DOI looks like 10.1234/abcd.`) };
}

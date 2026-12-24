import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { HREF } from "../../route";
import type { IconName } from "../../ui/Icon";
import { passageHash, readerHref } from "../reader/target";
import type { NoteEntry, NoteKind } from "./note-list";

/** How each kind of note is drawn and called, wherever one is listed (note-parts.js `KIND`). */
export const KIND: Record<NoteKind, { readonly icon: IconName; readonly name: MessageDescriptor }> =
  {
    free: { icon: "file-text", name: msg`Note` },
    source: { icon: "book-open", name: msg`Note on a source` },
    cell: { icon: "notebook", name: msg`Note on a notebook cell` },
    file: { icon: "file", name: msg`Note on a file` },
    link: { icon: "link", name: msg`Note on a web page` },
  };

/** The address of what a note is on, when it has one of its own: a page of a PDF, a web page. */
export function placeHref({ place, origin }: Pick<NoteEntry, "place" | "origin">, quote = "") {
  if (place === undefined) return undefined;
  if (place.url !== undefined) return /^https?:\/\//i.test(place.url) ? place.url : undefined;
  if (origin === "source" && (place.ref ?? place.file) !== undefined) {
    const base = readerHref(
      place.ref === undefined ? { path: place.file as string } : { ref: place.ref },
    );
    return place.page === undefined ? base : passageHash(base, place.page, quote);
  }
  return origin === "cell" ? HREF.notebook : HREF.files;
}

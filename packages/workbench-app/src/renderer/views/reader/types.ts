import type { Rect } from "@kinquiria/library/annotations";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { Match } from "./anchor";

export type Annotation = Methods["annotations.list"]["result"]["annotations"][number];

/** A passage the person has just marked, before it is a file. */
export interface Pending {
  readonly page: number;
  readonly rects: readonly Rect[];
  /** Where the quote sits in the page's text; absent for a region drawn on a page with no text. */
  readonly quote?: { readonly pageText: string; readonly start: number; readonly end: number };
  /** The quoted words, for the popover and the note's first lines. */
  readonly words: string;
}

/** A figure, table or formula the reader found on a page, with its box in PDF points at scale 1 (reader.objects). */
export interface DetectedObject {
  readonly page: number;
  readonly kind: "figure" | "table" | "formula" | "image";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly caption?: string;
}

/** What the reader found in the text and on the pages of a PDF (reader.objects). */
export interface Found {
  readonly objects: readonly DetectedObject[];
  readonly headings: readonly Heading[];
}

/** A heading the reader found in the text, with its height on the page: the contents of a PDF that brings no bookmarks. */
/** What was read in a box of a page. */
export type Printed = Methods["reader.extract"]["result"];
export type Heading = Methods["reader.objects"]["result"]["headings"][number];

/**
 * Hand moves the page by dragging it; Select selects text to copy; neither creates anything. Highlight and Note are for
 * text; Figure takes a figure, a table or an equation, or draws a box. The hand takes a figure too, with a click.
 */
export type Tool = "hand" | "select" | "highlight" | "note" | "figure";

export interface PageMatches {
  readonly matches: readonly Match[];
  readonly current: number | undefined;
}

export const NO_MATCHES: PageMatches = { matches: [], current: undefined };

/** What was under the pointer at a right click on a page. */
export interface PageSpot {
  readonly x: number;
  readonly y: number;
  readonly made?: Pending | undefined;
  readonly annotation?: Annotation | undefined;
  readonly object?: Pending | undefined;
}

/** What a person does on a page. A preview that only reads answers none of it. */
export interface PageActions {
  /** Highlight or Note marked a passage or, on a page with no text, a region. */
  onPending(made: Pending): void;
  /** Select marked a passage; nothing when the selection is gone. */
  onSelected(made: Pending | undefined): void;
  /** A figure was chosen, or a box was drawn or adjusted; nothing when the press was somewhere else. */
  onFigure(made: Pending | undefined): void;
  onMenu(spot: PageSpot): void;
  onOpenAnnotation(id: string): void;
}
const nothing = () => undefined;
export const READS_ONLY: PageActions = {
  onPending: nothing,
  onSelected: nothing,
  onFigure: nothing,
  onMenu: nothing,
  onOpenAnnotation: nothing,
};

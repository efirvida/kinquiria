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

/** Hand moves the page by dragging it; Select selects text to copy; neither creates anything. Highlight, Note and Area annotate. */
export type Tool = "hand" | "select" | "highlight" | "note" | "area";

export interface PageMatches {
  readonly matches: readonly Match[];
  readonly current: number | undefined;
}

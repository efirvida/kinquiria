/**
 * Router rules of the bundled low-fidelity reader (ADR-0032 decision 6), derived on one
 * set of papers and tried on another. Each purpose has one source of truth and no alignment or
 * agreement decides what is kept. Data, not code: change a rule here, never in a reader.
 */

/** Why a purpose has the source it has. A source is changed only with a measurement that says so. */
export interface Measured {
  /** The versions that were compared. */
  readonly by: string;
  readonly on: string;
  readonly date: string;
  readonly result: string;
}

export interface LowFiRules {
  readonly id: string;
  /** Source of the canonical text and of the headings. */
  readonly text: string;
  readonly headings: string;
  /** Source of the layout blocks that annotate the text blocks, and when a block counts as on one. */
  readonly regions: {
    readonly source: string;
    readonly iou: number;
    readonly centreInside: boolean;
  };
  readonly tables: {
    readonly source: string;
    readonly dedupIou: number;
    readonly keepUnlinked: boolean;
  };
  readonly figures: {
    readonly sources: readonly string[];
    readonly dedupIou: number;
    /** An image is a figure only with a `Fig. N` caption within this many text lines. */
    readonly captionLines: number;
    /** What an image with no caption becomes: a low-confidence `image` entry that is not a figure. */
    readonly uncaptioned: "image";
  };
  /** For each purpose above, the measurement that gave it its source (ADR-0032, decision 6). */
  readonly measured: Readonly<
    Record<"text" | "headings" | "regions" | "tables" | "figures", Measured>
  >;
  /** Text lines within which a caption links to its table. */
  readonly captionLines: number;
  /** Purposes a missing member leaves unserved. */
  readonly degradedWithout: Readonly<Record<string, readonly string[]>>;
  /** Purposes this reader does not serve at all. */
  readonly notServed: readonly string[];
}

const MEMBERS = "pdfjs-dist 6.4.299, liteparse 2.17.0, pdf_oxide 0.3";
const PAPERS = "24 PDFs of a library of papers; the order found on one half, tried on the other";
const measured = (result: string): Measured =>
  Object.freeze({ by: MEMBERS, on: PAPERS, date: "2026-10-27", result });

export const LOWFI_RULES: LowFiRules = Object.freeze({
  // Version 6 takes its text from `pdfjs-text@6`.
  id: "lowfi-reader@6",
  text: "pdfjs",
  headings: "pdfjs",
  regions: Object.freeze({ source: "liteparse", iou: 0.3, centreInside: true }),
  tables: Object.freeze({ source: "liteparse", dedupIou: 0.5, keepUnlinked: true }),
  figures: Object.freeze({
    sources: Object.freeze(["pdfjs-images", "liteparse"]),
    dedupIou: 0.5,
    captionLines: 1.5,
    uncaptioned: "image" as const,
  }),
  measured: Object.freeze({
    text: measured("pdfjs has 98.7 % of the words"),
    headings: measured("pdfjs has most of the numbered headings, in their order"),
    regions: measured("every block of liteparse has its place on the page"),
    tables: measured(
      "near a caption, liteparse finds 60.6 % of the tables; the others together 4.6 %",
    ),
    figures: measured(
      "with a caption near, 27 figures more than expected; keeping every image, 785 more",
    ),
  }),
  captionLines: 1.5,
  degradedWithout: Object.freeze({ liteparse: Object.freeze(["tables", "regions"]) }),
  notServed: Object.freeze(["formulas", "references"]),
});

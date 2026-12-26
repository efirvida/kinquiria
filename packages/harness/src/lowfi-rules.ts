/**
 * Router rules of the bundled low-fidelity reader (ADR-0032 decision 6), derived on one
 * set of papers and tried on another. Each purpose has one source of truth and no alignment or
 * agreement decides what is kept. Data, not code: change a rule here, never in a reader.
 */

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
  /** Text lines within which a caption links to its table. */
  readonly captionLines: number;
  /** Purposes a missing member leaves unserved. */
  readonly degradedWithout: Readonly<Record<string, readonly string[]>>;
  /** Purposes this reader does not serve at all. */
  readonly notServed: readonly string[];
}

export const LOWFI_RULES: LowFiRules = Object.freeze({
  // Version 2 takes its text from `pdfjs-text@2`.
  id: "lowfi-reader@2",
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
  captionLines: 1.5,
  degradedWithout: Object.freeze({ liteparse: Object.freeze(["tables", "regions"]) }),
  notServed: Object.freeze(["formulas", "references"]),
});

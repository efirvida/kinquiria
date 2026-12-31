/**
 * Locators — ADR-0006.
 *
 * A locator is a STRUCTURAL ADDRESS into an exact asset revision, plus an
 * optional textual payload. It is serialized with W3C Web Annotation selectors
 * instead of an invented format. The address depends on the media type: a page
 * and region of a PDF, a JSON Pointer into a run output, a CSV row/column/cell,
 * or a character/line range of plain text.
 *
 * The quote is evidence, never an address: its strength is bounded by the
 * extractor that produced the text, so it can only add positive evidence or
 * evidence of misplacement to the locator-validity check, never reject on its
 * own absence.
 */

import type { CheckOutcome } from "./checks.js";
import type { ValidationProblem } from "./events.js";
import { isNonEmptyString, isNonNegativeInteger, isPlainObject } from "./guards.js";

/** The fragment specifications a structural address may conform to, one per media type. */
export const FRAGMENT_SPEC = {
  /** RFC 3778, `application/pdf`: `page=12&viewrect=x,y,w,h`. */
  pdf: "http://tools.ietf.org/rfc/rfc3778",
  /** RFC 6901 JSON Pointer, for run outputs and other JSON assets: `/output/w_tip`. */
  json: "http://tools.ietf.org/rfc/rfc6901",
  /** RFC 7111, `text/csv`: `row=5`, `col=2-*`, `cell=4,1-6,2`. */
  csv: "http://tools.ietf.org/rfc/rfc7111",
  /** RFC 5147, `text/plain`: `char=10,40`, `line=3,5`. */
  text: "http://tools.ietf.org/rfc/rfc5147",
} as const;

export type FragmentSpec = (typeof FRAGMENT_SPEC)[keyof typeof FRAGMENT_SPEC];

/** Kept for readability at PDF call sites. */
export const PDF_FRAGMENT_SPEC = FRAGMENT_SPEC.pdf;

/** The structural address into the asset, in the fragment syntax of its media type. */
export interface FragmentSelector {
  readonly type: "FragmentSelector";
  readonly conformsTo: FragmentSpec;
  readonly value: string;
}

/** The evidence payload, matched tolerantly against an extraction. */
export interface TextQuoteSelector {
  readonly type: "TextQuoteSelector";
  readonly exact: string;
  readonly prefix?: string;
  readonly suffix?: string;
}

/** The text representation a character offset indexes. Offsets mean nothing without it. */
export interface TextRepresentation {
  /** Content hash of the extracted text asset. */
  readonly assetId: string;
  /** Extractor and version that produced it, for example `grobid@0.9.1`. */
  readonly extractor: string;
}

/** Character offsets into one named text representation. */
export interface TextPositionSelector {
  readonly type: "TextPositionSelector";
  readonly start: number;
  readonly end: number;
  readonly representation: TextRepresentation;
}

export type Selector = FragmentSelector | TextQuoteSelector | TextPositionSelector;

/** Where in an asset the evidence is. At least one structural fragment selector is required. */
export interface Locator {
  /** Content hash of the original asset bytes. */
  readonly assetId: string;
  readonly selectors: readonly Selector[];
}

const CSV_PART =
  /^(?:(?:row|col)=[1-9]\d*(?:-(?:[1-9]\d*|\*))?|cell=[1-9]\d*,[1-9]\d*(?:-(?:[1-9]\d*,[1-9]\d*|\*))?)$/;

/** Whether `value` is well-formed in the fragment syntax of `spec`, and what it must contain if not. */
const FRAGMENT_SYNTAX: Readonly<
  Record<FragmentSpec, { readonly valid: (value: string) => boolean; readonly expected: string }>
> = {
  [FRAGMENT_SPEC.pdf]: {
    valid: (value) => value.split("&").some((part) => /^page=[1-9]\d*$/.test(part)),
    expected: "must contain page=N with N a positive integer",
  },
  [FRAGMENT_SPEC.json]: {
    // RFC 6901: empty (whole document) or "/"-prefixed tokens where "~" is only "~0" or "~1".
    valid: (value) => value === "" || /^(?:\/(?:[^~/]|~[01])*)+$/.test(value),
    expected: "must be a JSON Pointer: empty or /-prefixed tokens, with ~ only as ~0 or ~1",
  },
  [FRAGMENT_SPEC.csv]: {
    valid: (value) => value.split(";").every((part) => CSV_PART.test(part)),
    expected: "must be RFC 7111 row=, col= or cell= selections, 1-based, separated by ;",
  },
  [FRAGMENT_SPEC.text]: {
    valid: (value) => /^(?:char|line)=(?:\d+|\d+,\d*|,\d+)$/.test(value),
    expected: "must be RFC 5147 char= or line= with a position or a range",
  },
};

function isFragmentSpec(value: unknown): value is FragmentSpec {
  return Object.values(FRAGMENT_SPEC).includes(value as FragmentSpec);
}

function checkSelector(selector: unknown, at: string, problems: ValidationProblem[]): boolean {
  if (!isPlainObject(selector)) {
    problems.push({ path: at, message: "must be an object" });
    return false;
  }
  switch (selector.type) {
    case "FragmentSelector": {
      if (!isFragmentSpec(selector.conformsTo)) {
        problems.push({
          path: `${at}.conformsTo`,
          message: `must be one of ${Object.values(FRAGMENT_SPEC).join(", ")}`,
        });
        return false;
      }
      const syntax = FRAGMENT_SYNTAX[selector.conformsTo];
      if (typeof selector.value !== "string" || !syntax.valid(selector.value)) {
        problems.push({ path: `${at}.value`, message: syntax.expected });
      }
      return true;
    }
    case "TextQuoteSelector":
      if (!isNonEmptyString(selector.exact)) {
        problems.push({ path: `${at}.exact`, message: "must be a non-empty quote" });
      }
      for (const key of ["prefix", "suffix"] as const) {
        if (selector[key] !== undefined && typeof selector[key] !== "string") {
          problems.push({ path: `${at}.${key}`, message: "must be a string when present" });
        }
      }
      return false;
    case "TextPositionSelector": {
      if (!isNonNegativeInteger(selector.start)) {
        problems.push({ path: `${at}.start`, message: "must be a non-negative integer" });
      } else if (!isNonNegativeInteger(selector.end) || selector.end <= selector.start) {
        problems.push({ path: `${at}.end`, message: "must be an integer greater than start" });
      }
      const representation = selector.representation;
      if (
        !isPlainObject(representation) ||
        !isNonEmptyString(representation.assetId) ||
        !isNonEmptyString(representation.extractor)
      ) {
        problems.push({
          path: `${at}.representation`,
          message: "must name the text asset and the extractor version the offsets index",
        });
      }
      return false;
    }
    default:
      problems.push({
        path: `${at}.type`,
        message: `unsupported selector type: ${String(selector.type)}`,
      });
      return false;
  }
}

/**
 * Validate a locator's STRUCTURE. Whether it resolves against an asset is the
 * locator-validity check, decided by {@link decideLocatorValidity}.
 */
export function validateLocator(value: unknown): readonly ValidationProblem[] {
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "locator must be an object" }];
  }
  const problems: ValidationProblem[] = [];

  if (!isNonEmptyString(value.assetId)) {
    problems.push({ path: "$.assetId", message: "must be the content hash of the original asset" });
  }

  if (!Array.isArray(value.selectors)) {
    problems.push({ path: "$.selectors", message: "must be an array of selectors" });
    return problems;
  }

  let hasStructuralAddress = false;
  value.selectors.forEach((selector, index) => {
    if (checkSelector(selector, `$.selectors[${index}]`, problems)) hasStructuralAddress = true;
  });
  if (!hasStructuralAddress) {
    problems.push({
      path: "$.selectors",
      message:
        "must include a structural FragmentSelector (PDF, JSON Pointer, CSV or plain text): a quote is evidence, not an address",
    });
  }

  return problems;
}

/**
 * The quote match (ADR-0006, amendments 2026-12-10 and 2026-12-26). The version names the procedure AND its
 * threshold, so a validity result made with an older one can be shown as not current, as a check is (ADR-0001).
 * Change the threshold or the form compared only together with the version.
 *
 * - `quote-match@1`: Unicode compatibility form, and runs of whitespace as one space.
 * - `quote-match@2`: also a passage that goes over the end of a line, whatever its quote kept of that end, and a page
 *   whose signs an older reading named wrongly (see {@link PageWords}).
 * - `quote-match@3`: also what is raised, with its mark or without it ("m^2", "m2", "m²").
 * - `quote-match@4`: also with other spaces, or none: two readers of a page do not agree on the space beside what is raised
 *   ("M^(1/4)[5]", "M1/4 [5]"). The space between two words counts, and between two figures: "10 20" is not "1020".
 */
export const QUOTE_MATCH_VERSION = "quote-match@4";
/**
 * Minimum similarity, 0 to 1, for a text to count as the quote. There is no fuzzy step: the quote and the text are
 * compared after normalization (see {@link normalizeQuoteText}), so the threshold is 1.
 */
export const QUOTE_MATCH_THRESHOLD = 1;

/** The text of a page or of a document, to look for a quote in. */
export interface PageWords {
  /** What the page shows. */
  readonly text: string;
  /**
   * The same page as it was read before, where that is not the same: with its signs as the PDF names them ("2 0.37" for
   * "− 0.37"), or with what is raised out of its line. A quote taken then has it so.
   */
  readonly before?: readonly string[];
}

/**
 * The form both sides of a quote comparison take. It is only compared, never shown or kept, so it can lose what a line end
 * leaves in doubt: "accord- ing", "accord-ing" and "according" are one, and so are "well-known" and "wellknown". A hyphen beside a
 * figure stays, because "10-20" is not "1020". A space is left out unless it is between two letters or two figures: two readers of a PDF
 * do not agree on it, and a line may end there. The mark of what is raised goes too: the compatibility form of "m²" is "m2".
 */
export function normalizeQuoteText(text: string): string {
  return (
    text
      .normalize("NFKC")
      .replace(/\s+/gu, " ")
      .trim()
      // A dash that touches what is before it goes on in the next line; one between two spaces is punctuation.
      .replace(/(?<=\S[-\u00ad\u2010-\u2014]) (?=\S)/gu, "")
      .replace(/\^\(([^()]*)\)|\^(?=\S)/gu, "$1")
      .replace(/ ?([/\u2212±∓×+=<>≤≥]) ?/gu, "$1")
      .replace(/(?<=^|[\p{L}\p{M}])[-\u00ad\u2010](?=[\p{L}\p{M}]|$)/gu, "")
      .replace(
        /(?<![\p{L}\p{M}\p{N}]) | (?![\p{L}\p{N}])|(?<=[\p{L}\p{M}]) (?=\p{N})|(?<=\p{N}) (?=\p{L})/gu,
        "",
      )
  );
}

/** In how many places `exact` is found in `page` under {@link QUOTE_MATCH_VERSION}; an empty quote is found nowhere. */
export function countQuoteMatches(page: string | PageWords, exact: string): number {
  const needle = normalizeQuoteText(exact);
  if (needle === "") return 0;
  const { text, before = [] }: PageWords = typeof page === "string" ? { text: page } : page;
  for (const reading of [text, ...before]) {
    const count = countIn(normalizeQuoteText(reading), needle);
    if (count > 0) return count;
  }
  return 0;
}

function countIn(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) count++;
  return count;
}

/**
 * Where a quote search found the payload. `absent` means no quote was supplied; `ambiguous` that it matches
 * more than one place and the structural address cannot choose between them.
 */
export type QuoteObservation = "absent" | "in-region" | "elsewhere" | "nowhere" | "ambiguous";

export interface LocatorObservation {
  readonly attempted: boolean;
  readonly assetAvailable: boolean;
  /** The page exists, the region lies within it, and the asset hash matches. */
  readonly structureResolves: boolean;
  readonly quote: QuoteObservation;
}

/** The reason of each decision, as the records of the ledger keep it. The page of a claim says it in plain words. */
export const LOCATOR_REASONS = {
  notAttempted: "locator validity was not attempted",
  noAsset: "the asset revision is unavailable",
  noPlace: "the structural address does not resolve in this asset revision",
  inPlace: "the quote was found inside the addressed region",
  elsewhere: "misplaced locator: the quote was found with confidence outside the addressed region",
  nowhere:
    "the address resolves but the extractor found the quote nowhere; extractor blindness is not evidence of absence",
  ambiguous:
    "the quote matches more than one place and the structural address cannot choose between them; it needs a person's review",
  noQuote: "the structural address resolves",
} as const;
/** What a decision does not say when the locator has no words to compare. */
export const NO_QUOTE_LIMIT = "structural only: no quote supplied";

export interface LocatorDecision {
  readonly outcome: CheckOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  /** The {@link QUOTE_MATCH_VERSION} this result was decided with. */
  readonly quoteMatch: string;
}

/**
 * The asymmetric locator-validity rule of ADR-0006.
 *
 * Extractor blindness is not evidence of absence, so a quote found nowhere is
 * `inconclusive`. A quote found confidently elsewhere IS evidence: the locator
 * is misplaced. A quote found in more than one place that the address does not choose
 * between is `inconclusive` too: never a pass and never a fail.
 */
export function decideLocatorValidity(observation: LocatorObservation): LocatorDecision {
  return { ...decide(observation), quoteMatch: QUOTE_MATCH_VERSION };
}

function decide(observation: LocatorObservation): Omit<LocatorDecision, "quoteMatch"> {
  if (!observation.attempted) {
    return { outcome: "not_run", reason: LOCATOR_REASONS.notAttempted, limitations: [] };
  }
  if (!observation.assetAvailable) {
    return {
      outcome: "inconclusive",
      reason: LOCATOR_REASONS.noAsset,
      limitations: [],
    };
  }
  if (!observation.structureResolves) {
    return {
      outcome: "fail",
      reason: LOCATOR_REASONS.noPlace,
      limitations: [],
    };
  }
  switch (observation.quote) {
    case "in-region":
      return {
        outcome: "pass",
        reason: LOCATOR_REASONS.inPlace,
        limitations: [],
      };
    case "elsewhere":
      return {
        outcome: "fail",
        reason: LOCATOR_REASONS.elsewhere,
        limitations: [],
      };
    case "nowhere":
      return {
        outcome: "inconclusive",
        reason: LOCATOR_REASONS.nowhere,
        limitations: [],
      };
    case "ambiguous":
      return {
        outcome: "inconclusive",
        reason: LOCATOR_REASONS.ambiguous,
        limitations: [],
      };
    case "absent":
      return {
        outcome: "pass",
        reason: LOCATOR_REASONS.noQuote,
        limitations: [NO_QUOTE_LIMIT],
      };
  }
}

/** The place in the PDF of the page that a locator is of, from 1; nothing for a locator of something else. */
export function pdfPageOf(selectors: readonly Selector[]): number | undefined {
  for (const one of selectors) {
    if (one.type !== "FragmentSelector" || one.conformsTo !== FRAGMENT_SPEC.pdf) continue;
    const page = /(?:^|&)page=([1-9]\d*)(?:&|$)/.exec(one.value)?.[1];
    if (page !== undefined) return Number(page);
  }
  return undefined;
}

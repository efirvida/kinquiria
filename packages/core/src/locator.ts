/**
 * Locators — ADR-0006, ARCHITECTURE.md §12.2.
 *
 * A locator is a STRUCTURAL ADDRESS into an exact asset revision (page and
 * region), plus an optional textual payload. It is serialized with W3C Web
 * Annotation selectors instead of an invented format.
 *
 * The quote is evidence, never an address: its strength is bounded by the
 * extractor that produced the text, so it can only add positive evidence or
 * evidence of misplacement to the locator-validity check, never reject on its
 * own absence.
 */

import type { CheckOutcome } from "./checks.js";
import type { ValidationProblem } from "./events.js";

/** RFC 3778 fragment identifiers for `application/pdf`: `page=12&viewrect=x,y,w,h`. */
export const PDF_FRAGMENT_SPEC = "http://tools.ietf.org/rfc/rfc3778";

/** The structural address: page and optional region of the original PDF bytes. */
export interface FragmentSelector {
  readonly type: "FragmentSelector";
  readonly conformsTo: typeof PDF_FRAGMENT_SPEC;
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

/** Where in an asset the evidence is. At least one PDF fragment selector is required. */
export interface Locator {
  /** Content hash of the original asset bytes. */
  readonly assetId: string;
  readonly selectors: readonly Selector[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function hasPositivePage(fragment: string): boolean {
  return fragment.split("&").some((part) => /^page=[1-9]\d*$/.test(part));
}

function checkSelector(selector: unknown, at: string, problems: ValidationProblem[]): boolean {
  if (!isPlainObject(selector)) {
    problems.push({ path: at, message: "must be an object" });
    return false;
  }
  switch (selector.type) {
    case "FragmentSelector": {
      const conforms = selector.conformsTo === PDF_FRAGMENT_SPEC;
      if (!conforms) {
        problems.push({ path: `${at}.conformsTo`, message: `must be ${PDF_FRAGMENT_SPEC}` });
      }
      if (typeof selector.value !== "string" || !hasPositivePage(selector.value)) {
        problems.push({
          path: `${at}.value`,
          message: "must contain page=N with N a positive integer",
        });
      }
      return conforms;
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
      message: "must include a PDF FragmentSelector: a quote is evidence, not an address",
    });
  }

  return problems;
}

/** Where a fuzzy quote search found the payload. `absent` means no quote was supplied. */
export type QuoteObservation = "absent" | "in-region" | "elsewhere" | "nowhere";

export interface LocatorObservation {
  readonly attempted: boolean;
  readonly assetAvailable: boolean;
  /** The page exists, the region lies within it, and the asset hash matches. */
  readonly structureResolves: boolean;
  readonly quote: QuoteObservation;
}

export interface LocatorDecision {
  readonly outcome: CheckOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
}

/**
 * The asymmetric locator-validity rule of ADR-0006.
 *
 * Extractor blindness is not evidence of absence, so a quote found nowhere is
 * `inconclusive`. A quote found confidently elsewhere IS evidence: the locator
 * is misplaced.
 */
export function decideLocatorValidity(observation: LocatorObservation): LocatorDecision {
  if (!observation.attempted) {
    return { outcome: "not_run", reason: "locator validity was not attempted", limitations: [] };
  }
  if (!observation.assetAvailable) {
    return {
      outcome: "inconclusive",
      reason: "the asset revision is unavailable",
      limitations: [],
    };
  }
  if (!observation.structureResolves) {
    return {
      outcome: "fail",
      reason: "the structural address does not resolve in this asset revision",
      limitations: [],
    };
  }
  switch (observation.quote) {
    case "in-region":
      return {
        outcome: "pass",
        reason: "the quote was found inside the addressed region",
        limitations: [],
      };
    case "elsewhere":
      return {
        outcome: "fail",
        reason:
          "misplaced locator: the quote was found with confidence outside the addressed region",
        limitations: [],
      };
    case "nowhere":
      return {
        outcome: "inconclusive",
        reason:
          "the address resolves but the extractor found the quote nowhere; extractor blindness is not evidence of absence",
        limitations: [],
      };
    case "absent":
      return {
        outcome: "pass",
        reason: "the structural address resolves",
        limitations: ["structural only: no quote supplied"],
      };
  }
}

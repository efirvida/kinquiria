/**
 * Bibliographic normalization — ARCHITECTURE.md §22.2.2 step 2, ADR-0005.
 *
 * Normalization produces a COMPARABLE representation without destroying the
 * raw value. It never decides identity: a title key is not proof that two works
 * are the same, and a person-name key is not proof that two people are. Every
 * rule is named, and the whole set is versioned, so a decision can record which
 * rule produced the value it compared.
 */

import type { BibliographicIdScheme } from "./records.js";

/** The version of the complete rule set. A rule change means a new version. */
export const NORMALIZATION_VERSION = "biblio-normalize.v2";

/** A normalized value with the raw input and the rule that produced it. */
export interface NormalizedValue {
  readonly raw: string;
  readonly value: string;
  readonly rule: string;
}

function trimmed(raw: string): string {
  return raw.trim();
}

/** ISO 7064 MOD 11-2 check digit used by ORCID. */
function orcidCheckDigit(body: string): string {
  let total = 0;
  for (const character of body) total = (total + Number(character)) * 2;
  const digit = (12 - (total % 11)) % 11;
  return digit === 10 ? "X" : String(digit);
}

const DOI_RE = /^10\.\d{4,9}\/\S+$/;
const ARXIV_NEW_RE = /^\d{4}\.\d{4,5}$/;
const ARXIV_OLD_RE = /^[a-z][a-z-]*(?:\.[A-Z]{2})?\/\d{7}$/;
const OPENALEX_RE = /^W\d+$/;

function normalizeDoi(raw: string): string | undefined {
  let value = trimmed(raw)
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:/i, "");
  value = value
    .replace(/[.,;]+$/, "")
    .trim()
    .toLowerCase();
  return DOI_RE.test(value) ? value : undefined;
}

function normalizeArxiv(raw: string): string | undefined {
  const value = trimmed(raw)
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, "")
    .replace(/^arxiv:/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/v\d+$/i, "")
    .toLowerCase();
  return ARXIV_NEW_RE.test(value) || ARXIV_OLD_RE.test(value) ? value : undefined;
}

function normalizeOrcid(raw: string): string | undefined {
  const compact = trimmed(raw)
    .replace(/^https?:\/\/orcid\.org\//i, "")
    .replace(/^orcid:/i, "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  if (!/^[0-9]{15}[0-9X]$/.test(compact)) return undefined;
  const body = compact.slice(0, 15);
  const check = compact.slice(15);
  if (orcidCheckDigit(body) !== check) return undefined;
  return `${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}-${body.slice(12, 15)}${check}`;
}

function normalizeIsbn(raw: string): string | undefined {
  const value = trimmed(raw).replace(/[\s-]/g, "").toLowerCase();
  if (!/^(?:[0-9]{9}[0-9x]|[0-9]{13})$/.test(value)) return undefined;
  return value;
}

function normalizeIssn(raw: string): string | undefined {
  const value = trimmed(raw).replace(/[\s-]/g, "").toUpperCase();
  if (!/^[0-9]{7}[0-9X]$/.test(value)) return undefined;
  return `${value.slice(0, 4)}-${value.slice(4)}`;
}

function normalizePmcid(raw: string): string | undefined {
  const value = trimmed(raw).replace(/^pmc/i, "").replace(/[\s-]/g, "");
  return /^[0-9]+$/.test(value) ? `PMC${value}` : undefined;
}

function normalizePmid(raw: string): string | undefined {
  const value = trimmed(raw).replace(/[\s-]/g, "");
  return /^[0-9]+$/.test(value) ? value : undefined;
}

function normalizeOpenalex(raw: string): string | undefined {
  const value = trimmed(raw).toUpperCase();
  return OPENALEX_RE.test(value) ? value : undefined;
}

function normalizeUrl(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(trimmed(raw));
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  url.hash = "";
  return url.toString();
}

/** Rule ids per scheme. A scheme without a rule is not normalized, only trimmed. */
export const IDENTIFIER_RULE = {
  doi: "doi.casefold",
  arxiv: "arxiv.strip-version",
  orcid: "orcid.hyphenate",
  isbn: "isbn.digits",
  issn: "issn.hyphenate",
  pmcid: "pmcid.uppercase",
  pmid: "pmid.numeric",
  openalex: "openalex.uppercase",
  url: "url.rfc3986",
  other: "none",
} as const;

/**
 * Normalize one identifier. `undefined` means "this value does not conform to
 * the scheme's rule": the caller must keep it raw, never silently store a guess.
 */
export function normalizeIdentifier(
  scheme: BibliographicIdScheme,
  raw: string,
): NormalizedValue | undefined {
  if (trimmed(raw).length === 0) return undefined;
  const rules: Record<BibliographicIdScheme, (value: string) => string | undefined> = {
    doi: normalizeDoi,
    arxiv: normalizeArxiv,
    orcid: normalizeOrcid,
    isbn: normalizeIsbn,
    issn: normalizeIssn,
    pmcid: normalizePmcid,
    pmid: normalizePmid,
    openalex: normalizeOpenalex,
    url: normalizeUrl,
    other: () => undefined,
  };
  const value = rules[scheme](raw);
  return value === undefined ? undefined : { raw, value, rule: IDENTIFIER_RULE[scheme] };
}

/** Display normalization: NFKC, whitespace collapsed. Case and diacritics kept. */
export function normalizeTitle(raw: string): string {
  return raw.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/**
 * A comparison key for titles: NFKC, diacritics folded, case folded, every
 * non-alphanumeric run collapsed to one space. Equal keys are a candidate
 * signal, never an identity decision.
 */
export function titleKey(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** A person name split as a source declares it. Absent parts are absent, not empty. */
export interface PersonName {
  readonly family?: string;
  readonly given?: string;
}

/** Remove one enclosing name group only when it encloses the entire component. */
function ungroupName(value: string): string {
  if (!value.startsWith("{") || !value.endsWith("}")) return value;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "\\") {
      index += 1;
      continue;
    }
    if (value[index] === "{") depth += 1;
    if (value[index] === "}") depth -= 1;
    if (depth === 0 && index < value.length - 1) return value;
  }
  return depth === 0 ? value.slice(1, -1).trim() : value;
}

/** Protected name groups are BibTeX syntax, not a rule for other adapters. */
export function parsePersonName(raw: string, bibtex = false): PersonName {
  const value = normalizeTitle(raw);
  if (value.length === 0) return {};
  if (!bibtex) {
    const comma = value.indexOf(",");
    if (comma >= 0) {
      const family = value.slice(0, comma).trim();
      const given = value.slice(comma + 1).trim();
      return given.length > 0 ? { family, given } : { family };
    }
  }
  const grouped = bibtex ? ungroupName(value) : value;
  if (grouped !== value) return { family: grouped };
  let comma = -1;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "\\") {
      index += 1;
      continue;
    }
    if (value[index] === "{") depth += 1;
    else if (value[index] === "}") depth -= 1;
    else if (bibtex && value[index] === "," && depth === 0) {
      comma = index;
      break;
    }
  }
  if (comma >= 0) {
    const family = ungroupName(value.slice(0, comma).trim());
    const given = ungroupName(value.slice(comma + 1).trim());
    return given.length > 0 ? { family, given } : { family };
  }
  const tokens = value.split(" ").filter((token) => token.length > 0);
  if (tokens.length === 1) return { family: tokens[0] as string };
  const family = tokens[tokens.length - 1] as string;
  return { family, given: tokens.slice(0, -1).join(" ") };
}

function foldText(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function initialsOf(given: string): string {
  return foldText(given)
    .split(/[\s.-]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.slice(0, 1))
    .join("");
}

/**
 * A comparison key for a person: folded family name plus initials. It cannot
 * distinguish homonyms, so equal keys only propose a candidate.
 */
export function personNameKey(raw: string, bibtex = false): string {
  const parsed = parsePersonName(raw, bibtex);
  const family = foldText(parsed.family ?? "");
  const initials = parsed.given === undefined ? "" : initialsOf(parsed.given);
  return `${family}|${initials}`;
}

const YEAR_RE = /^(\d{4})(?:-\d{2}(?:-\d{2})?)?$/;

/** The year of an ISO date or bare year. Ambiguous date text is refused, not guessed. */
export function normalizeYear(raw: string): number | undefined {
  const match = YEAR_RE.exec(trimmed(raw));
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

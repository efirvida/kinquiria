/**
 * RIS, CSL-JSON, recorded provider payload and extracted-reference adapters.
 *
 * Each route keeps the raw text, the declared values and the problems it found,
 * and resolves nothing. A provider response is read from a recorded payload —
 * M2a performs no network call — and its provider, returned count and field
 * coverage travel with the entries, so a partial response can never be read as
 * "this work has no citations" (ADR-0005).
 */

import { ingestBibtex } from "./bibtex.js";
import {
  ADAPTER_VERSION,
  type AuthorDetail,
  compactFields,
  hashText,
  type IngestedEntry,
  type IngestResult,
  splitAuthors,
  splitKeywords,
} from "./ingest.js";
import { atomEntries, jsonProviderEntries, pubmedXmlEntries } from "./provider-adapters.js";
import type { ImportFormat } from "./records.js";

/** The providers whose recorded payload shapes this build understands. */
export const PROVIDER = {
  crossref: "crossref",
  openalex: "openalex",
  arxiv: "arxiv",
  semanticscholar: "semanticscholar",
  pubmed: "pubmed",
  ieee: "ieee",
  scopus: "scopus",
  wos: "wos",
} as const;

export type ProviderName = (typeof PROVIDER)[keyof typeof PROVIDER];

interface IngestOptions {
  readonly inputName?: string;
  readonly provider?: ProviderName;
}

function result(
  format: ImportFormat,
  adapterVersion: string,
  text: string,
  options: IngestOptions,
  entries: readonly IngestedEntry[],
  problems: readonly string[],
  extra: { readonly provider?: string; readonly coverage?: { readonly returned: number } } = {},
): IngestResult {
  return {
    format,
    adapterVersion,
    ...(options.inputName === undefined ? {} : { inputName: options.inputName }),
    ...(extra.provider === undefined ? {} : { provider: extra.provider }),
    ...(extra.coverage === undefined ? {} : { coverage: extra.coverage }),
    payloadHash: hashText(text),
    entries,
    problems,
  };
}

function entry(
  position: number,
  raw: string,
  fields: Record<string, unknown>,
  problems: string[],
): IngestedEntry {
  return {
    position,
    raw,
    rawHash: hashText(raw),
    fields: compactFields(fields),
    problems,
  };
}

function first(
  tags: ReadonlyMap<string, readonly string[]>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const value = tags.get(name)?.find((candidate) => candidate.length > 0);
    if (value !== undefined) return value;
  }
  return undefined;
}

// ------------------------------------------------------------------- RIS

interface RisLine {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

function risLines(text: string): RisLine[] {
  const lines: RisLine[] = [];
  let start = 0;
  for (const line of text.split("\n")) {
    lines.push({ text: line.replace(/\r$/, ""), start, end: start + line.length });
    start += line.length + 1;
  }
  return lines;
}

function risEntry(
  position: number,
  tags: ReadonlyMap<string, readonly string[]>,
  raw: string,
): IngestedEntry {
  const title = first(tags, "TI", "T1");
  const pages =
    first(tags, "SP") === undefined
      ? undefined
      : first(tags, "EP") === undefined
        ? first(tags, "SP")
        : `${first(tags, "SP") as string}-${first(tags, "EP") as string}`;
  const keywords = tags.get("KW") ?? [];
  const parsed: IngestedEntry = entry(
    position,
    raw,
    {
      title,
      authors: tags.get("AU") ?? tags.get("A1"),
      year: first(tags, "PY", "Y1", "DA"),
      container: first(tags, "JO", "T2", "JF", "BT"),
      doi: first(tags, "DO"),
      isbn: first(tags, "SN"),
      url: first(tags, "UR"),
      keywords: keywords.length === 0 ? undefined : keywords,
      abstract: first(tags, "AB"),
      volume: first(tags, "VL"),
      pages,
      publisher: first(tags, "PB"),
      entryType: first(tags, "TY"),
    },
    title === undefined ? ["entry has no title"] : [],
  );
  const key = first(tags, "ID");
  return key === undefined ? parsed : { ...parsed, key };
}

/** Ingest an RIS payload. Records problems; never throws. */
export function ingestRis(text: string, options: IngestOptions = {}): IngestResult {
  const entries: IngestedEntry[] = [];
  const problems: string[] = [];
  let current: { start: number; tags: Map<string, string[]> } | undefined;

  for (const line of risLines(text)) {
    const tag = /^([A-Z][A-Z0-9]) {2}-(?: (.*))?$/.exec(line.text);
    if (tag === null) continue;
    const name = tag[1] as string;
    const value = (tag[2] ?? "").trim();
    if (name === "TY") {
      current = { start: line.start, tags: new Map([["TY", [value]]]) };
      continue;
    }
    if (name === "ER") {
      if (current === undefined) continue;
      const raw = text.slice(current.start, line.end);
      entries.push(risEntry(entries.length, current.tags, raw));
      current = undefined;
      continue;
    }
    if (current === undefined) continue;
    const values = current.tags.get(name) ?? [];
    values.push(value);
    current.tags.set(name, values);
  }
  if (current !== undefined) problems.push(`unterminated record at offset ${current.start}`);

  return result("ris", ADAPTER_VERSION.ris, text, options, entries, problems);
}

// -------------------------------------------------------------- CSL-JSON

function parsedJson(text: string): { value: unknown } | { problem: string } {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { problem: "payload is not valid JSON" };
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function firstOf(value: unknown): string | undefined {
  return Array.isArray(value) ? asString(value[0]) : asString(value);
}

/** Authors of a Crossref item with the ORCID and affiliation names it gives, aligned by index. */
function crossrefAuthors(value: unknown): {
  names: readonly string[] | undefined;
  details: readonly (AuthorDetail | undefined)[] | undefined;
} {
  if (!Array.isArray(value)) return { names: undefined, details: undefined };
  const names: string[] = [];
  const details: (AuthorDetail | undefined)[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const family = asString(record.family);
    const given = asString(record.given);
    const literal = asString(record.literal ?? record.name);
    const name =
      family !== undefined && given !== undefined ? `${family}, ${given}` : (family ?? literal);
    if (name === undefined) continue;
    names.push(name);
    const affiliations = (Array.isArray(record.affiliation) ? record.affiliation : [])
      .map((a) => asString((a as Record<string, unknown> | null)?.name))
      .filter((n): n is string => n !== undefined)
      .map((n) => ({ name: n }));
    const orcid = asString(record.ORCID);
    details.push(
      orcid === undefined && affiliations.length === 0
        ? undefined
        : { ...(orcid ? { orcid } : {}), ...(affiliations.length > 0 ? { affiliations } : {}) },
    );
  }
  return names.length === 0
    ? { names: undefined, details: undefined }
    : { names, details: details.some((d) => d !== undefined) ? details : undefined };
}

function nameList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const family = asString(record.family);
    const given = asString(record.given);
    const literal = asString(record.literal ?? record.name);
    if (family !== undefined && given !== undefined) names.push(`${family}, ${given}`);
    else if (family !== undefined) names.push(family);
    else if (literal !== undefined) names.push(literal);
  }
  return names.length === 0 ? undefined : names;
}

function yearOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const parts = (value as Record<string, unknown>)["date-parts"];
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return undefined;
  const year = parts[0][0];
  return typeof year === "number" ? String(year) : asString(year);
}

/** A single ORCID declared by exactly one CSL author, when the item states one. */
function singleOrcid(record: Record<string, unknown>): string | undefined {
  if (!Array.isArray(record.author) || record.author.length !== 1) return undefined;
  const author = record.author[0];
  if (typeof author !== "object" || author === null) return undefined;
  return asString((author as Record<string, unknown>).ORCID);
}

function cslEntry(item: unknown, position: number): IngestedEntry {
  const record = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const title = asString(record.title);
  const keyword = record.keyword;
  const keywords = Array.isArray(keyword)
    ? keyword.filter((value): value is string => typeof value === "string")
    : asString(keyword) === undefined
      ? undefined
      : splitKeywords(asString(keyword) as string);
  const parsed = entry(
    position,
    JSON.stringify(item),
    {
      title,
      authors: nameList(record.author),
      year: yearOf(record.issued),
      container: firstOf(record["container-title"]),
      doi: asString(record.DOI),
      isbn: firstOf(record.ISBN),
      url: asString(record.URL),
      keywords,
      abstract: asString(record.abstract),
      volume: asString(record.volume),
      pages: asString(record.page),
      publisher: asString(record.publisher),
      entryType: asString(record.type),
      orcid: singleOrcid(record),
    },
    title === undefined ? ["entry has no title"] : [],
  );
  const key = asString(record.id);
  return key === undefined ? parsed : { ...parsed, key };
}

function itemsFromJson(
  text: string,
  pick: (value: unknown) => unknown[] | undefined,
): {
  items: unknown[];
  problems: string[];
} {
  const parsed = parsedJson(text);
  if ("problem" in parsed) return { items: [], problems: [parsed.problem] };
  const items = pick(parsed.value);
  if (items === undefined) return { items: [], problems: ["payload must be a JSON array"] };
  return { items, problems: [] };
}

/** Ingest a CSL-JSON payload: an array of items. Records problems; never throws. */
export function ingestCslJson(text: string, options: IngestOptions = {}): IngestResult {
  const { items, problems } = itemsFromJson(text, (value) =>
    Array.isArray(value) ? value : undefined,
  );
  const entries = items.map((item, index) => cslEntry(item, index));
  return result("csl-json", ADAPTER_VERSION.cslJson, text, options, entries, problems);
}

// ------------------------------------------------------- provider payload

function providerItems(provider: ProviderName, value: unknown): unknown[] | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (provider === PROVIDER.crossref) {
    const message = record.message;
    if (typeof message !== "object" || message === null) return undefined;
    const items = (message as Record<string, unknown>).items;
    return Array.isArray(items) ? items : undefined;
  }
  return Array.isArray(record.results) ? record.results : undefined;
}

function objectValue(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function objectList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(objectValue) : [];
}

function distinctStrings(values: unknown[]): string[] {
  return [...new Set(values.map(asString).filter((v): v is string => v !== undefined))];
}

function pageCount(first: unknown, last: unknown): number | undefined {
  const plainInteger = (v: unknown) =>
    (typeof v === "string" && /^\d+$/.test(v)) ||
    (typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
  if (!plainInteger(first) || !plainInteger(last)) return undefined;
  const start = Number(first);
  const end = Number(last);
  const count = end - start + 1;
  return Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    end >= start &&
    Number.isSafeInteger(count)
    ? count
    : undefined;
}

function crossrefSourceType(value: unknown): string | undefined {
  const type = asString(value);
  if (type === undefined) return undefined;
  switch (type) {
    case "journal-article":
      return "journal";
    case "proceedings-article":
      return "conference";
    case "book-chapter":
    case "book":
    case "monograph":
      return "book";
    case "posted-content":
      return "repository";
    default:
      return "other";
  }
}

function creativeCommonsUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.hostname === "creativecommons.org" || url.hostname.endsWith(".creativecommons.org");
  } catch {
    return false;
  }
}

/** What each type of update of Crossref says about the work. */
const NOTICES = {
  retraction: "retraction",
  withdrawal: "retraction",
  removal: "retraction",
  partial_retraction: "partial_retraction",
  expression_of_concern: "concern",
  correction: "correction",
  corrigendum: "correction",
  erratum: "correction",
  addendum: "correction",
  clarification: "correction",
} as const;

/** Publishers write the type by hand: "Erratum", "expression-of-concern". Another version or edition is not a notice. */
export function noticeKind(type: unknown): (typeof NOTICES)[keyof typeof NOTICES] | undefined {
  const name = `${type}`.toLowerCase().replaceAll("-", "_");
  return Object.hasOwn(NOTICES, name) ? NOTICES[name as keyof typeof NOTICES] : undefined;
}

function crossrefEntry(item: unknown, position: number): IngestedEntry {
  const record = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const crossref = crossrefAuthors(record.author);
  const title = firstOf(record.title);
  const subject = Array.isArray(record.subject)
    ? record.subject.filter((value): value is string => typeof value === "string")
    : undefined;
  return entry(
    position,
    JSON.stringify(item),
    {
      title,
      authors: crossref.names,
      authorDetails: crossref.details,
      year: yearOf(record.issued),
      container: firstOf(record["container-title"]),
      doi: asString(record.DOI),
      url: asString(record.URL),
      abstract: asString(record.abstract),
      keywords: subject === undefined || subject.length === 0 ? undefined : subject,
      subjects: subject,
      citations:
        typeof record["is-referenced-by-count"] === "number"
          ? record["is-referenced-by-count"]
          : undefined,
      language: asString(record.language),
      funders: distinctStrings(objectList(record.funder).map((f) => f.name)),
      issn: firstOf(record.ISSN),
      sourceType: crossrefSourceType(record.type),
      pdfUrl: asString(
        objectList(record.link).find((l) => l["content-type"] === "application/pdf")?.URL,
      ),
      openAccess: objectList(record.license).some(
        (l) => l["content-version"] === "vor" && creativeCommonsUrl(l.URL),
      )
        ? true
        : undefined,
      // Seen in live answers of 2026-12-29. That there is no notice does not say that it was not retracted.
      retracted: objectList(record["updated-by"]).some(
        ({ type }) => noticeKind(type) === "retraction",
      )
        ? true
        : undefined,
      pageCount:
        typeof record.page === "string" && /^\d+-\d+$/.test(record.page)
          ? pageCount(...(record.page.split("-") as [string, string]))
          : undefined,
      referenceDois: objectList(record.reference)
        .map((r) => r.DOI)
        .filter((doi): doi is string => typeof doi === "string"),
      volume: asString(record.volume),
      pages: asString(record.page),
      publisher: asString(record.publisher),
      entryType: asString(record.type),
      providerId: asString(record.DOI),
    },
    title === undefined ? ["entry has no title"] : [],
  );
}

/** OpenAlex supplies word positions, not prose. Invalid or incomplete indexes assert no abstract. */
function openalexAbstract(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const words = new Map<number, string>();
  for (const [word, positions] of Object.entries(value)) {
    if (word.trim() === "" || !Array.isArray(positions) || positions.length === 0) return undefined;
    for (const position of positions) {
      if (!Number.isSafeInteger(position) || position < 0 || words.has(position)) return undefined;
      words.set(position, word);
    }
  }
  if (words.size === 0) return undefined;
  // Sort actual positions rather than allocating an array sized by an untrusted index.
  const ordered = [...words].sort(([a], [b]) => a - b);
  if (ordered.some(([position], index) => position !== index)) return undefined;
  return ordered.map(([, word]) => word).join(" ");
}

function articleUrl(url: string | undefined): string | undefined {
  return url === undefined || isProviderPage(url) ? undefined : url;
}

/** A metadata provider's own record page (OpenAlex, Semantic Scholar): not where the article lives. */
export function isProviderPage(url: string): boolean {
  return /^https?:\/\/(?:[a-z]+\.)?(?:openalex\.org|semanticscholar\.org)\//i.test(url);
}

/** The number of an author, without the address it comes as. */
const openAlexAuthor = (id: string | undefined): string | undefined =>
  /(?:^|\/)(A\d+)$/i.exec(id ?? "")?.[1]?.toUpperCase();

function openalexEntry(item: unknown, position: number): IngestedEntry {
  const record = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const id = asString(record.id);
  const providerId = id?.replace(/^https?:\/\/openalex\.org\//i, "");
  const authorships = Array.isArray(record.authorships) ? record.authorships : [];
  const authors: string[] = [];
  const authorDetails: (AuthorDetail | undefined)[] = [];
  for (const authorship of authorships) {
    if (typeof authorship !== "object" || authorship === null) continue;
    const entryRecord = authorship as Record<string, unknown>;
    const author = entryRecord.author;
    if (typeof author !== "object" || author === null) continue;
    const name = asString((author as Record<string, unknown>).display_name);
    if (name === undefined) continue;
    authors.push(name);
    const orcid = asString((author as Record<string, unknown>).orcid);
    const institutions = (Array.isArray(entryRecord.institutions) ? entryRecord.institutions : [])
      .map((i) => (typeof i === "object" && i !== null ? (i as Record<string, unknown>) : {}))
      .map((i) => {
        const institution = asString(i.display_name);
        const ror = asString(i.ror)?.replace(/^https?:\/\/ror\.org\//i, "");
        const country = asString(i.country_code);
        return institution === undefined
          ? undefined
          : { name: institution, ...(ror ? { ror } : {}), ...(country ? { country } : {}) };
      })
      .filter((i): i is NonNullable<typeof i> => i !== undefined);
    const openalex = openAlexAuthor(asString((author as Record<string, unknown>).id));
    authorDetails.push(
      orcid === undefined && openalex === undefined && institutions.length === 0
        ? undefined
        : {
            ...(orcid ? { orcid } : {}),
            ...(openalex ? { openalex } : {}),
            ...(institutions.length > 0 ? { affiliations: institutions } : {}),
          },
    );
  }
  const keywords = Array.isArray(record.keywords)
    ? record.keywords
        .map((keyword) =>
          typeof keyword === "object" && keyword !== null
            ? asString((keyword as Record<string, unknown>).display_name)
            : asString(keyword),
        )
        .filter((keyword): keyword is string => keyword !== undefined)
    : undefined;
  const location = record.primary_location;
  const source =
    typeof location === "object" && location !== null
      ? (location as Record<string, unknown>).source
      : undefined;
  const title = asString(record.display_name) ?? asString(record.title);
  const topics = objectList(record.topics);
  const sourceRecord = objectValue(source);
  const biblio = objectValue(record.biblio);
  // referenced_works contains OpenAlex ids, NOT DOIs; do not map it to referenceDois.
  return entry(
    position,
    JSON.stringify(item),
    {
      title,
      authors: authors.length === 0 ? undefined : authors,
      abstract: openalexAbstract(record.abstract_inverted_index),
      authorDetails: authorDetails.some((d) => d !== undefined) ? authorDetails : undefined,
      year:
        typeof record.publication_year === "number"
          ? String(record.publication_year)
          : asString(record.publication_year),
      container:
        typeof source === "object" && source !== null
          ? asString((source as Record<string, unknown>).display_name)
          : undefined,
      doi: asString(record.doi)?.replace(/^https?:\/\/doi\.org\//i, ""),
      // The work's address is the article's landing page, never OpenAlex's own record (ADR-0028).
      url: articleUrl(asString(objectValue(record.primary_location).landing_page_url)),
      openAccess:
        typeof objectValue(record.open_access).is_oa === "boolean"
          ? objectValue(record.open_access).is_oa
          : undefined,
      pdfUrl: asString(objectValue(record.best_oa_location).pdf_url),
      morePdfUrls: (() => {
        // Every open copy OpenAlex lists, beyond the best one, so acquisition can try them (#155).
        const best = asString(objectValue(record.best_oa_location).pdf_url);
        const extra = distinctStrings(
          objectList(record.locations)
            .filter((l) => l.is_oa === true)
            .map((l) => (typeof l.pdf_url === "string" ? l.pdf_url.trim() : undefined))
            .filter((u) => u !== best),
        );
        return extra && extra.length > 0 ? extra : undefined;
      })(),
      retracted: typeof record.is_retracted === "boolean" ? record.is_retracted : undefined,
      citations: typeof record.cited_by_count === "number" ? record.cited_by_count : undefined,
      fieldsOfStudy: distinctStrings(
        [...topics, objectValue(record.primary_topic)].map(
          (t) => objectValue(t.field).display_name,
        ),
      ),
      subjects: distinctStrings(topics.map((t) => objectValue(t.subfield).display_name)),
      language: asString(record.language),
      funders: distinctStrings(objectList(record.funders).map((f) => f.display_name)),
      issn: asString(sourceRecord.issn_l) ?? firstOf(sourceRecord.issn),
      sourceType: asString(sourceRecord.type),
      pageCount: pageCount(biblio.first_page, biblio.last_page),
      keywords: keywords === undefined || keywords.length === 0 ? undefined : keywords,
      entryType: asString(record.type),
      providerId,
      openalex: providerId,
    },
    title === undefined ? ["entry has no title"] : [],
  );
}

/** Ingest a recorded provider response. No network call happens here. */
export function ingestProviderJson(text: string, options: IngestOptions = {}): IngestResult {
  const provider = options.provider ?? PROVIDER.crossref;
  if (provider !== PROVIDER.crossref && provider !== PROVIDER.openalex)
    return ingestFurtherProvider(text, provider, options);
  const parsed = parsedJson(text);
  if ("problem" in parsed) {
    return result(
      "provider-json",
      ADAPTER_VERSION.providerJson,
      text,
      { ...options, provider },
      [],
      [parsed.problem],
    );
  }
  const items = providerItems(provider, parsed.value);
  if (items === undefined) {
    return result(
      "provider-json",
      ADAPTER_VERSION.providerJson,
      text,
      { ...options, provider },
      [],
      [
        provider === PROVIDER.crossref
          ? "payload has no message.items array"
          : "payload has no results array",
      ],
    );
  }
  const entries = items.map((item, index) =>
    provider === PROVIDER.crossref ? crossrefEntry(item, index) : openalexEntry(item, index),
  );
  return result(
    "provider-json",
    ADAPTER_VERSION.providerJson,
    text,
    { ...options, provider },
    entries,
    [],
    { provider, coverage: { returned: items.length } },
  );
}

function ingestFurtherProvider(
  text: string,
  provider: ProviderName,
  options: IngestOptions,
): IngestResult {
  const context = { ...options, provider };
  const parsed = parsedJson(text);
  if ("problem" in parsed)
    return result(
      "provider-json",
      ADAPTER_VERSION.providerJson,
      text,
      context,
      [],
      [parsed.problem],
    );
  const read = jsonProviderEntries(provider, parsed.value);
  if ("problem" in read)
    return result("provider-json", ADAPTER_VERSION.providerJson, text, context, [], [read.problem]);
  return result("provider-json", ADAPTER_VERSION.providerJson, text, context, read.entries, [], {
    provider,
    coverage: { returned: read.entries.length },
  });
}

/** Ingest a recorded arXiv Atom response. No network call happens here. */
export function ingestProviderAtom(text: string, options: IngestOptions = {}): IngestResult {
  const provider = options.provider ?? PROVIDER.arxiv;
  const read = atomEntries(text);
  if ("problem" in read)
    return result(
      "provider-atom",
      ADAPTER_VERSION.providerAtom,
      text,
      { ...options, provider },
      [],
      [read.problem],
    );
  return result(
    "provider-atom",
    ADAPTER_VERSION.providerAtom,
    text,
    { ...options, provider },
    read.entries,
    [],
    {
      provider,
      coverage: { returned: read.entries.length },
    },
  );
}

/** Ingest a recorded PubMed efetch response (XML). No network call happens here. */
export function ingestProviderXml(text: string, options: IngestOptions = {}): IngestResult {
  const provider = options.provider ?? PROVIDER.pubmed;
  const read = pubmedXmlEntries(text);
  if ("problem" in read)
    return result(
      "provider-xml",
      ADAPTER_VERSION.providerXml,
      text,
      { ...options, provider },
      [],
      [read.problem],
    );
  return result(
    "provider-xml",
    ADAPTER_VERSION.providerXml,
    text,
    { ...options, provider },
    read.entries,
    [],
    {
      provider,
      coverage: { returned: read.entries.length },
    },
  );
}

// -------------------------------------------------- extracted references

/** Ingest references extracted from a document: raw text, positions and declared values. */
export function ingestExtractedReferences(text: string, options: IngestOptions = {}): IngestResult {
  const parsed = parsedJson(text);
  if ("problem" in parsed) {
    return result(
      "extracted-references",
      ADAPTER_VERSION.extractedReferences,
      text,
      options,
      [],
      [parsed.problem],
    );
  }
  const payload = parsed.value;
  const references =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>).references
      : undefined;
  if (!Array.isArray(references)) {
    return result(
      "extracted-references",
      ADAPTER_VERSION.extractedReferences,
      text,
      options,
      [],
      ["references must be a JSON array"],
    );
  }
  const entries = references.map((reference, index): IngestedEntry => {
    const record = (typeof reference === "object" && reference !== null ? reference : {}) as Record<
      string,
      unknown
    >;
    const rawText = asString(record.rawText);
    const position = typeof record.position === "number" ? record.position : index;
    const declaredAuthors = Array.isArray(record.authors)
      ? record.authors.filter((author): author is string => typeof author === "string")
      : asString(record.authors) === undefined
        ? undefined
        : splitAuthors(asString(record.authors) as string, " and ");
    const parsedEntry = entry(
      position,
      rawText ?? JSON.stringify(reference),
      {
        title: asString(record.title),
        authors: declaredAuthors,
        year: asString(record.year),
        doi: asString(record.doi),
        url: asString(record.url),
        keywords: Array.isArray(record.keywords)
          ? record.keywords.filter((keyword): keyword is string => typeof keyword === "string")
          : undefined,
      },
      rawText === undefined ? ["reference has no text"] : [],
    );
    const key = asString(record.key);
    return key === undefined ? parsedEntry : { ...parsedEntry, key };
  });
  return result(
    "extracted-references",
    ADAPTER_VERSION.extractedReferences,
    text,
    options,
    entries,
    [],
  );
}

// -------------------------------------------------------------- dispatch

/** Route a payload through the adapter its format names. */
export function ingest(
  format: ImportFormat,
  text: string,
  options: IngestOptions = {},
): IngestResult {
  switch (format) {
    case "bibtex":
      return ingestBibtex(text, options);
    case "ris":
      return ingestRis(text, options);
    case "csl-json":
      return ingestCslJson(text, options);
    case "provider-json":
      return ingestProviderJson(text, options);
    case "provider-atom":
      return ingestProviderAtom(text, options);
    case "provider-xml":
      return ingestProviderXml(text, options);
    case "extracted-references":
      return ingestExtractedReferences(text, options);
  }
}

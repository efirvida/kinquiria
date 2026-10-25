import { DESCRIPTOR_FIELDS, type DescriptorFields, type DescriptorRecord } from "./records.js";

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function union(values: readonly (readonly string[] | undefined)[]): string[] {
  const found = new Map<string, string>();
  for (const list of values) {
    for (const raw of list ?? []) {
      const value = raw.trim();
      if (value && !found.has(value.toLowerCase())) found.set(value.toLowerCase(), value);
    }
  }
  return [...found.values()].sort(compare);
}

/**
 * Merge dated provider assertions, not scientific authority. A retraction flag
 * here is a provider's claim and never writes a ledger retraction.
 * Provider name, observation time and record id break ties deterministically.
 */
export function describeSource(descriptors: readonly DescriptorRecord[], sourceId: string) {
  const records = descriptors
    .filter((d) => d.sourceId === sourceId)
    .sort(
      (a, b) =>
        compare(a.provider, b.provider) ||
        compare(a.asOf, b.asOf) ||
        compare(a.id, b.id) ||
        compare(JSON.stringify(a.fields), JSON.stringify(b.fields)),
    );
  const providers = (items: readonly DescriptorRecord[]) =>
    [...new Set(items.map((d) => d.provider))].sort(compare);
  const fields = records.map((d) => d.fields);
  const first = (key: "language" | "issn" | "sourceType") =>
    fields.map((f) => f[key]?.trim()).find((v) => v);
  const maximum = (values: readonly (number | undefined)[]) => {
    const stated = values.filter((n): n is number => n !== undefined);
    return stated.length === 0 ? undefined : Math.max(...stated);
  };
  const spoke = records.filter((d) => d.fields.openAccess !== undefined);
  const open = spoke.some((d) => d.fields.openAccess === true);
  const addresses = (f: DescriptorFields) => [
    ...(f.pdfUrl ? [f.pdfUrl] : []),
    ...(f.morePdfUrls ?? []),
  ];
  const urls = [...new Set(fields.flatMap(addresses))].sort(compare);
  const conflictFields = ["language", "issn", "sourceType", "openAccess", "retracted"] as const;
  const conflicts = conflictFields.flatMap((field) => {
    const values = records.flatMap((d) => {
      const value = d.fields[field];
      return value === undefined || value === "" ? [] : [{ provider: d.provider, value }];
    });
    const unique = values.filter(
      (v, i) =>
        values.findIndex((other) => other.provider === v.provider && other.value === v.value) === i,
    );
    return new Set(unique.map((v) => v.value)).size > 1 &&
      new Set(unique.map((v) => v.provider)).size > 1
      ? [{ field, values: unique }]
      : [];
  });
  return {
    foundIn: providers(records),
    pdfUrls: urls.map((url) => ({
      url,
      providers: providers(records.filter((d) => addresses(d.fields).includes(url))),
    })),
    openAccess: {
      value: spoke.length === 0 ? ("unknown" as const) : open,
      by: providers(spoke.filter((d) => d.fields.openAccess === open)),
    },
    retracted: {
      asserted: records.some((d) => d.fields.retracted === true),
      by: providers(records.filter((d) => d.fields.retracted === true)),
    },
    citations: {
      max: maximum(fields.map((f) => f.citations)),
      byProvider: records.flatMap((d) =>
        d.fields.citations === undefined
          ? []
          : [{ provider: d.provider, count: d.fields.citations, asOf: d.asOf }],
      ),
    },
    fieldsOfStudy: union(fields.map((f) => f.fieldsOfStudy)),
    subjects: union(fields.map((f) => f.subjects)),
    funders: union(fields.map((f) => f.funders)),
    language: first("language"),
    issn: first("issn"),
    sourceType: first("sourceType"),
    pageCount: maximum(fields.map((f) => f.pageCount)),
    comments: fields
      .flatMap((f) => (f.comments ? [f.comments] : []))
      .sort((a, b) => b.length - a.length || compare(a, b))[0],
    referenceDois: union(fields.map((f) => f.referenceDois)),
    citedByDois: union(fields.map((f) => f.citedByDois)),
    conflicts,
  };
}

/** Repeated entries in one import share the same deterministic merge policy. */
export function mergeDescriptorFields(records: readonly DescriptorRecord[]): DescriptorFields {
  const sourceId = records[0]?.sourceId ?? "";
  const view = describeSource(records, sourceId);
  const merged: Record<string, unknown> = {};
  for (const field of DESCRIPTOR_FIELDS) {
    if (!records.some((d) => d.fields[field] !== undefined)) continue;
    switch (field) {
      case "pdfUrl":
        merged[field] = view.pdfUrls[0]?.url;
        break;
      case "morePdfUrls": {
        const rest = view.pdfUrls.slice(1).map((u) => u.url);
        if (rest.length > 0) merged[field] = rest;
        break;
      }
      case "openAccess":
        merged[field] = view.openAccess.value;
        break;
      case "retracted":
        merged[field] = view.retracted.asserted;
        break;
      case "citations":
        merged[field] = view.citations.max;
        break;
      default:
        merged[field] = view[field];
    }
  }
  return merged as DescriptorFields;
}

const DOI_VALUE = /^10\.\d{4,9}\/\S+$/;

/**
 * Make a provider's descriptor values fit the record's limits instead of failing the whole import:
 * DOIs are trimmed, lowercased, stripped of a doi.org prefix and deduplicated (values that are not
 * DOIs are dropped); lists and strings are cut to their maxima; a value of the wrong kind is
 * dropped. What the provider said is kept in the import's raw entry.
 */
export function normalizeDescriptorValues(
  input: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const text = (v: unknown, max = 2000) =>
    typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : undefined;
  const list = (v: unknown, max = 200) => {
    if (!Array.isArray(v)) return undefined;
    const items = [
      ...new Set(v.map((x) => text(x)).filter((x): x is string => x !== undefined)),
    ].slice(0, max);
    return items.length === 0 ? undefined : items;
  };
  const dois = (v: unknown) => {
    if (!Array.isArray(v)) return undefined;
    const items = [
      ...new Set(
        v
          .map((x) => text(x))
          .filter((x): x is string => x !== undefined)
          .map((x) => x.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase())
          .filter((x) => DOI_VALUE.test(x)),
      ),
    ]
      .sort()
      .slice(0, 1000);
    return items.length === 0 ? undefined : items;
  };
  for (const [key, value] of Object.entries(input)) {
    let normalized: unknown;
    switch (key) {
      case "referenceDois":
      case "citedByDois":
        normalized = dois(value);
        break;
      case "fieldsOfStudy":
      case "subjects":
      case "funders":
        normalized = list(value);
        break;
      case "openAccess":
      case "retracted":
        normalized = typeof value === "boolean" ? value : undefined;
        break;
      case "citations":
      case "pageCount":
        normalized =
          typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
        break;
      default:
        normalized = text(value);
    }
    if (normalized !== undefined) out[key] = normalized;
  }
  return out;
}

import type { AuthorDetail, IngestedFields } from "@kinquiria/library";

/** A name or a title without what two sources write differently: accents, capitals and stops. */
export function normalizedTitle(title: string | undefined): string {
  return (title ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
const present = (value: unknown): boolean =>
  value !== undefined && !(typeof value === "string" && value.trim() === "");

/** Two providers disagreed on a boolean descriptor. The merged value stays an OR; this lists the disagreement. */
export interface FieldConflict {
  readonly field: "openAccess" | "retracted";
  readonly values: readonly boolean[];
  /** Which provider said which value, when the callers named the providers. Absent on works stored before. */
  readonly said?: readonly { readonly provider: string; readonly value: boolean }[];
}

/** Combine descriptions, not raw payloads. First declarations win scalar ties. */
export function mergeFields(a: IngestedFields, b: IngestedFields): IngestedFields {
  return mergeFieldsWithConflicts(a, b).fields;
}

/** As `mergeFields`, and also lists `openAccess`/`retracted` values that disagree (a retraction from any provider still wins). With `sources` naming who gave `a` and `b`, each conflict also says who said what. */
export function mergeFieldsWithConflicts(
  a: IngestedFields,
  b: IngestedFields,
  sources?: { readonly a: string; readonly b: string },
): { fields: IngestedFields; conflicts: FieldConflict[] } {
  const conflicts: FieldConflict[] = [];
  const out: Record<string, unknown> = {};
  for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const key = field as keyof IngestedFields;
    const value = present(a[key]) ? a[key] : b[key];
    if (present(value)) out[field] = value;
  }
  for (const field of [
    "keywords",
    "subjects",
    "fieldsOfStudy",
    "funders",
    "morePdfUrls",
    "referenceDois",
    "citedByDois",
  ] as const) {
    if (a[field] === undefined && b[field] === undefined) continue;
    const seen = new Set<string>();
    out[field] = [...(a[field] ?? []), ...(b[field] ?? [])].filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  // Equal-length abstracts use a deterministic tie-break so provider order cannot change them.
  if (a.abstract !== undefined || b.abstract !== undefined) {
    out.abstract = [a.abstract, b.abstract]
      .filter((v): v is string => present(v))
      .sort((x, y) => y.length - x.length || (x < y ? -1 : x > y ? 1 : 0))[0];
    if (out.abstract === undefined) delete out.abstract;
  }
  if (a.citations !== undefined || b.citations !== undefined)
    out.citations = Math.max(a.citations ?? -Infinity, b.citations ?? -Infinity);
  for (const field of ["openAccess", "retracted"] as const)
    if (a[field] !== undefined || b[field] !== undefined) {
      out[field] = a[field] === true || b[field] === true;
      if (a[field] !== undefined && b[field] !== undefined && a[field] !== b[field])
        conflicts.push({
          field,
          values: [a[field] as boolean, b[field] as boolean],
          ...(sources === undefined
            ? {}
            : {
                said: [
                  { provider: sources.a, value: a[field] as boolean },
                  { provider: sources.b, value: b[field] as boolean },
                ],
              }),
        });
    }

  const authors =
    (b.authors?.length ?? 0) > (a.authors?.length ?? 0) ? b.authors : (a.authors ?? b.authors);
  if (authors !== undefined) out.authors = [...authors];
  if (authors !== undefined && (a.authorDetails !== undefined || b.authorDetails !== undefined)) {
    const details = new Map<string, AuthorDetail>();
    for (const source of [a, b])
      source.authors?.forEach((name, index) => {
        const extra = source.authorDetails?.[index];
        // JSON round trips represent an absent aligned detail as null.
        if (extra == null) return;
        const key = normalizedTitle(name);
        const earlier = details.get(key);
        const affiliations = new Map<string, NonNullable<AuthorDetail["affiliations"]>[number]>();
        for (const item of [...(earlier?.affiliations ?? []), ...(extra.affiliations ?? [])]) {
          const institution = normalizedTitle(item.name);
          const known = affiliations.get(institution);
          affiliations.set(institution, {
            ...item,
            ...known,
            ...(known?.ror || item.ror ? { ror: known?.ror || item.ror } : {}),
            ...(known?.country || item.country ? { country: known?.country || item.country } : {}),
          });
        }
        const orcid = earlier?.orcid || extra.orcid;
        const openalex = earlier?.openalex || extra.openalex;
        details.set(key, {
          ...(orcid ? { orcid } : {}),
          ...(openalex ? { openalex } : {}),
          ...(earlier?.affiliations !== undefined || extra.affiliations !== undefined
            ? { affiliations: [...affiliations.values()] }
            : {}),
        });
      });
    out.authorDetails = authors.map((name) => details.get(normalizedTitle(name)));
  }
  return { fields: out as IngestedFields, conflicts };
}

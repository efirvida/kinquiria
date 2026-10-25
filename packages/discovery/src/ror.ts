import type { HttpClient } from "./http.js";

export interface RorCandidate {
  /** ROR id without the URL prefix. */
  readonly ror: string;
  readonly name: string;
  readonly country?: string;
  readonly score?: number;
  /** The ROR API's own confidence flag: a hint for the person, never a decision. */
  readonly chosen?: boolean;
}

export type RorLookup =
  | { readonly status: "found"; readonly candidates: RorCandidate[] }
  | { readonly status: "invalid" | "not_found" }
  | { readonly status: "failed"; readonly message: string };

const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/**
 * Ask ROR's affiliation matcher (API v2, no key) for organisations that a free-text affiliation
 * may name (#156). Every candidate is returned with the API's score and `chosen` hint; turning one
 * into the affiliation's institution is a person's decision, recorded in the library.
 */
export async function resolveAffiliationRor(
  affiliation: string,
  http: HttpClient,
  options: { readonly signal?: AbortSignal } = {},
): Promise<RorLookup> {
  const query = affiliation.trim();
  if (query === "") return { status: "invalid" };
  try {
    const response = await http.get(
      `https://api.ror.org/v2/organizations?affiliation=${encodeURIComponent(query)}`,
      {
        headers: { Accept: "application/json" },
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      },
    );
    if (response.status < 200 || response.status >= 300)
      return { status: "failed", message: String(response.status) };
    const candidates: RorCandidate[] = [];
    for (const item of array(object(JSON.parse(response.body)).items)) {
      const organization = object(object(item).organization);
      const ror = text(organization.id)?.replace(/^https?:\/\/ror\.org\//, "");
      const names = array(organization.names).map(object);
      const name =
        text(names.find((n) => array(n.types).includes("ror_display"))?.value) ??
        text(names[0]?.value);
      if (ror === undefined || name === undefined) continue;
      const country = text(
        object(object(array(organization.locations)[0]).geonames_details).country_code,
      );
      const score = object(item).score;
      const chosen = object(item).chosen;
      candidates.push({
        ror,
        name,
        ...(country === undefined ? {} : { country }),
        ...(typeof score === "number" ? { score } : {}),
        ...(typeof chosen === "boolean" ? { chosen } : {}),
      });
    }
    return candidates.length === 0 ? { status: "not_found" } : { status: "found", candidates };
  } catch (error) {
    return { status: "failed", message: error instanceof Error ? error.message : "request failed" };
  }
}

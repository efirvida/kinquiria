import { normalizeIdentifier } from "@gentle-science/library";
import type { HttpClient } from "./http.js";

export interface OrcidEmployment {
  readonly organization: string;
  readonly ror?: string;
  readonly country?: string;
  readonly startYear?: number;
  readonly endYear?: number;
}

export type OrcidRecordLookup =
  | {
      readonly status: "found";
      readonly orcid: string;
      readonly displayName?: string;
      readonly otherNames: string[];
      readonly employments: OrcidEmployment[];
    }
  | { readonly status: "invalid" | "not_found" }
  | { readonly status: "failed"; readonly message: string };

const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
const year = (date: unknown): number | undefined => {
  const value = text(object(object(date).year).value);
  return value !== undefined && /^\d{4}$/.test(value) ? Number(value) : undefined;
};

/**
 * Read a known ORCID iD's public v3.0 record, never search by name.
 * Names and employments are the person's own assertions, not verified facts.
 * The public API needs neither a key nor a throttle; all requests use the injected client.
 */
export async function lookupOrcidRecord(
  orcid: string,
  http: HttpClient,
  options: { readonly signal?: AbortSignal } = {},
): Promise<OrcidRecordLookup> {
  const normalized = normalizeIdentifier("orcid", orcid);
  if (normalized === undefined) return { status: "invalid" };
  try {
    const response = await http.get(`https://pub.orcid.org/v3.0/${normalized.value}/record`, {
      headers: { Accept: "application/json" },
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (response.status === 404) return { status: "not_found" };
    if (response.status < 200 || response.status >= 300) {
      return { status: "failed", message: String(response.status) };
    }
    const record = object(JSON.parse(response.body));
    const person = object(record.person);
    const name = object(person.name);
    const displayName =
      text(object(name["credit-name"]).value) ??
      ([text(object(name["given-names"]).value), text(object(name["family-name"]).value)]
        .filter((part) => part !== undefined)
        .join(" ") ||
        undefined);
    const otherNames = array(object(person["other-names"])["other-name"])
      .map((item) => text(object(item).content))
      .filter((name): name is string => name !== undefined);
    const employments: OrcidEmployment[] = [];
    const groups = array(
      object(object(record["activities-summary"]).employments)["affiliation-group"],
    );
    for (const group of groups) {
      for (const summary of array(object(group).summaries)) {
        const employment = object(object(summary)["employment-summary"]);
        const organization = object(employment.organization);
        const organizationName = text(organization.name);
        if (organizationName === undefined) continue;
        const country = text(object(organization.address).country);
        const disambiguated = object(organization["disambiguated-organization"]);
        const ror =
          disambiguated["disambiguation-source"] === "ROR"
            ? text(disambiguated["disambiguated-organization-identifier"])?.replace(
                /^https:\/\/ror\.org\//,
                "",
              )
            : undefined;
        const startYear = year(employment["start-date"]);
        const endYear = year(employment["end-date"]);
        employments.push({
          organization: organizationName,
          ...(ror === undefined ? {} : { ror }),
          ...(country === undefined ? {} : { country }),
          ...(startYear === undefined ? {} : { startYear }),
          ...(endYear === undefined ? {} : { endYear }),
        });
      }
    }
    return {
      status: "found",
      orcid: normalized.value,
      ...(displayName === undefined ? {} : { displayName }),
      otherNames,
      employments,
    };
  } catch (error) {
    return { status: "failed", message: error instanceof Error ? error.message : String(error) };
  }
}

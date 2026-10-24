/**
 * Metadata for one known DOI, and the references a publisher deposited with it — ADR-0010
 * decision 2. Crossref only: free, no key. A deposit may be partial or absent, so an empty
 * reference list is a fact about the deposit, never "no citations" (ADR-0005).
 */

import type { HttpClient } from "./http.js";

export type WorkLookup =
  | { readonly status: "found"; readonly request: string; readonly work: Record<string, unknown> }
  | {
      readonly status: "not_found" | "failed" | "invalid";
      readonly request?: string;
      readonly detail: string;
    };

const DOI = /^10\.\d{4,9}\/\S+$/;

export async function lookupCrossrefWork(
  doi: string,
  http: HttpClient,
  options: { readonly mailto?: string; readonly signal?: AbortSignal } = {},
): Promise<WorkLookup> {
  const clean = doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  if (!DOI.test(clean)) return { status: "invalid", detail: "not a DOI" };
  const url = new URL(`https://api.crossref.org/works/${encodeURIComponent(clean)}`);
  if (options.mailto !== undefined) url.searchParams.set("mailto", options.mailto);
  const request = url.toString();
  try {
    const response = await http.get(
      request,
      options.signal ? { signal: options.signal } : undefined,
    );
    if (response.status === 404)
      return { status: "not_found", request, detail: "Crossref does not know this DOI" };
    if (response.status < 200 || response.status >= 300) {
      return { status: "failed", request, detail: `HTTP ${response.status}` };
    }
    const message = (JSON.parse(response.body) as { message?: unknown }).message;
    if (typeof message !== "object" || message === null) {
      return { status: "failed", request, detail: "the answer has no message" };
    }
    return { status: "found", request, work: message as Record<string, unknown> };
  } catch (error) {
    return {
      status: "failed",
      request,
      detail: error instanceof SyntaxError ? "the answer is not JSON" : (error as Error).message,
    };
  }
}

/** One deposited reference in the shape the library's extracted-references adapter reads. */
export interface DepositedReference {
  readonly position: number;
  readonly key?: string;
  readonly rawText: string;
  readonly doi?: string;
  readonly title?: string;
  readonly authors?: string;
  readonly year?: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

export function crossrefReferences(work: Record<string, unknown>): DepositedReference[] {
  const list = Array.isArray(work.reference) ? work.reference : [];
  return list.map((item, position) => {
    const r = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    const doi = text(r.DOI)?.toLowerCase();
    const title = text(r["article-title"]) ?? text(r["volume-title"]) ?? text(r["series-title"]);
    const authors = text(r.author);
    const year = text(r.year);
    const key = text(r.key);
    // The DOI stays in the raw text: a pending reference keeps only its text, and the DOI is what lets a person follow it.
    const written = text(r.unstructured);
    const rawText =
      written !== undefined
        ? doi !== undefined && !written.toLowerCase().includes(doi)
          ? `${written} doi:${doi}`
          : written
        : [authors, year && `(${year})`, title, doi && `doi:${doi}`].filter(Boolean).join(" ") ||
          `reference ${position + 1} (no text deposited)`;
    return {
      position,
      ...(key ? { key } : {}),
      rawText,
      ...(doi ? { doi } : {}),
      ...(title ? { title } : {}),
      ...(authors ? { authors } : {}),
      ...(year ? { year } : {}),
    };
  });
}

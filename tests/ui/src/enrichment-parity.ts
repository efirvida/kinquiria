import { type LibraryApp, startLibraryApp } from "./library-app.ts";

/**
 * The states of library-enrichment.html (an agent draft, ADR-0010 amendment 2026-12-10) the app reaches with a fake
 * Crossref. The dialog running and finished need a pass held half way: they are looked at in library.enrichment.spec.ts.
 */
export const ENRICHMENT_STATES = ["enriched", "enriched-nothing", "failed", "offline", "enrich-library-failed"] as const;
export type EnrichmentState = (typeof ENRICHMENT_STATES)[number];

/** What a database deposits for the first reference: the fields it lacks, or nothing it does not state already. */
const RECORD: Record<"enriched" | "enriched-nothing", object> = {
  enriched: { volume: "131", page: "105-119", publisher: "Recorded Press" },
  "enriched-nothing": { title: ["Any title: the reference states its own"] },
};

export async function startEnrichmentApp(state: EnrichmentState): Promise<LibraryApp & { release(): void }> {
  const mode = state === "failed" ? "down" : state === "enriched" || state === "enriched-nothing" ? state : "refused";
  const app = await startLibraryApp(
    mode === "refused"
      ? {}
      : {
          discoverHttp: {
            async get(url: string) {
              if (mode === "down") return { status: 503, headers: {}, body: "unavailable" };
              return url.startsWith("https://api.crossref.org/")
                ? { status: 200, headers: {}, body: JSON.stringify({ message: RECORD[mode] }) }
                : { status: 404, headers: {}, body: "" };
            },
          },
        },
  );
  return app as LibraryApp & { release(): void };
}

/** The first reference of the table is the one the mockup's dock describes: a person asks the databases about it. */
export async function enrichFirstReference(app: LibraryApp, state: EnrichmentState): Promise<void> {
  if (state === "offline" || state === "enrich-library-failed") return;
  const listed = (await app.call("library.sources", {})) as { rows: { libraryId: string; sourceId: string }[] };
  const first = listed.rows[0];
  if (first === undefined) throw new Error("the fixture has no reference");
  await app.call("library.enrich", { libraryId: first.libraryId, sourceId: first.sourceId });
}

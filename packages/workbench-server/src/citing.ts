/**
 * How other works cite a reference (ADR-0047, amendment of 2026-12-26): the sentences Semantic Scholar has, read when a
 * person asks and kept in the project with their date. A read that fails is said beside the last good one, which stays.
 */
import {
  type CredentialStore,
  type HttpClient,
  lookupCitingWorks,
  providerKey,
} from "@kinquiria/discovery";
import { citingSnapshots } from "@kinquiria/harness";
import { granted } from "./discover.js";
import { domainAsync } from "./errors.js";
import type { LibraryService } from "./library-service.js";
import type { Methods } from "./methods.js";
import { oneAtATime } from "./one-at-a-time.js";

type Params = Methods["library.source.citing"]["params"];
type Citing = Methods["library.source.citing"]["result"];

export function createCitingService(options: {
  readonly projectDir: string;
  readonly library: Pick<LibraryService, "source">;
  readonly http: HttpClient;
  readonly now: () => Date;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly credentialsPath: string;
  readonly credentials?: CredentialStore;
}) {
  const snapshots = citingSnapshots(options.projectDir);
  const together = oneAtATime<Citing>();
  const doiOf = (params: Params) =>
    options.library.source(params).metadata.identifiers.find(({ scheme }) => scheme === "doi")
      ?.value;

  function view(doi: string | undefined): Citing {
    if (doi === undefined) return { blocked: "no-doi" };
    const { read, failed } = snapshots.read(doi) ?? {};
    return {
      ...(read === undefined ? {} : { read }),
      ...(failed === undefined ? {} : { failed }),
      ...(granted(options.http) ? {} : { blocked: "no-grant" as const }),
    };
  }

  async function ask(doi: string): Promise<Citing> {
    const answer = await lookupCitingWorks(doi, {
      http: options.http,
      apiKey: providerKey("SEMANTIC_SCHOLAR_API_KEY", options),
    });
    const at = options.now().toISOString();
    if (answer.status === "read") {
      const { works, citations, cut } = answer;
      snapshots.write(doi, { doi, read: { asOf: at, citations, cut, works } });
    } else
      snapshots.write(doi, {
        ...snapshots.read(doi),
        doi,
        failed: { at, reason: answer.status },
      });
    return view(doi);
  }

  return {
    stored: (params: Params) => domainAsync(async () => view(doiOf(params))),
    read: (params: Params) =>
      domainAsync(async () => {
        const doi = doiOf(params);
        if (doi === undefined || !granted(options.http)) return view(doi);
        return together(doi, () => ask(doi));
      }),
  };
}

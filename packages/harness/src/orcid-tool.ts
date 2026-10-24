import {
  budgeted,
  fetchHttp,
  type HttpClient,
  lookupOrcidRecord,
  type OrcidRecordLookup,
} from "@gentle-science/discovery";

export interface OrcidRequest {
  readonly orcid: string;
  /** Most HTTP requests the lookup may make, 1 to 2. */
  readonly requestBudget: number;
}

export interface OrcidContext {
  readonly http?: HttpClient;
}

/** Read a known iD's public record; never search by name or write to a library. */
export async function lookupOrcid(
  request: OrcidRequest,
  context: OrcidContext = {},
): Promise<OrcidRecordLookup> {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 1 ||
    request.requestBudget > 2
  ) {
    throw new Error("requestBudget must be an integer from 1 to 2");
  }
  return lookupOrcidRecord(
    request.orcid,
    budgeted(
      context.http ?? fetchHttp({ userAgent: "gentle-science research harness" }),
      request.requestBudget,
    ),
  );
}

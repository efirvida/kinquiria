import { SaidError } from "@kinquiria/core";

/** What a person asked for cannot be done, in words they can read. */
export class ClaimRefusal extends SaidError {}

/** Why the ledger refused, in words; what no person can do anything about stays as it is said. */
export function refusedBy(problems: readonly string[]): ClaimRefusal {
  if (problems.some((problem) => problem.startsWith("stale or missing input")))
    return new ClaimRefusal(
      "The reference changed after its passage was looked for: look for the passages again.",
    );
  if (problems.some((problem) => problem.startsWith("ledger integrity")))
    return new ClaimRefusal(
      "Something in the record was changed outside the application: settle that first.",
    );
  return new ClaimRefusal(problems.join("; "));
}

/**
 * Which authors of a library are one person (ADR-0011 decision 5). The library proposes from a shared ORCID, or from
 * names that agree and coauthors in common; only the person joins them. The records of the works are not changed.
 */
import { userInfo } from "node:os";
import {
  authorDecisionsInForce,
  decideAuthors,
  LibraryCatalog,
  peopleEvidence,
  proposeAuthorMerges,
} from "@kinquiria/library";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

type Listed = Methods["library.people.list"]["result"]["proposals"][number];
const ACTOR = { id: "app:workbench" };

export function createPeopleService(options: {
  now: () => Date;
  target(libraryId: string): { root: string; readOnly: boolean };
  /** Every library of the project that can be written to: the others are nobody's to decide here. */
  writable(): { id: string; root: string }[];
  changed(libraryId: string): void;
}) {
  const person = `human:${userInfo().username}`;
  return {
    list(): Methods["library.people.list"]["result"] {
      return domain(() => ({
        proposals: options.writable().flatMap(({ id: libraryId, root }) => {
          const { state } = LibraryCatalog.open(root);
          const shown = (
            authorIds: readonly string[],
            rest: Pick<Listed, "state" | "decidedBy" | "decidedTs">,
          ): Listed => {
            const { names, coauthors, ...evidence } = peopleEvidence(state, authorIds);
            return {
              id: `${libraryId}-${authorIds.join("-")}`,
              libraryId,
              authorIds: [...authorIds],
              names: names.map((name) => ({ ...name })),
              coauthors: [...coauthors],
              ...evidence,
              ...rest,
            };
          };
          return [
            ...proposeAuthorMerges(state.authors, state.authorships, state.authorDecisions).map(
              ({ authorIds }) => shown(authorIds, { state: "pending" }),
            ),
            ...authorDecisionsInForce(state.authorDecisions ?? []).map((record) =>
              shown(record.authorIds, {
                state: record.decision === "same-person" ? "accepted" : "rejected",
                decidedBy: record.approvedBy,
                decidedTs: record.ts,
              }),
            ),
          ];
        }),
      }));
    },

    async decide(
      params: Methods["library.people.decide"]["params"],
    ): Promise<Methods["library.people.decide"]["result"]> {
      const { root, readOnly } = options.target(params.libraryId);
      if (readOnly)
        throw refusal("read_only_library", "library {libraryId} is read-only", {
          libraryId: params.libraryId,
        });
      const done = await domainAsync(() =>
        decideAuthors({
          root,
          authorIds: params.authorIds,
          decision: params.decision,
          approvedBy: person,
          actor: ACTOR,
          ts: options.now().toISOString(),
        }),
      );
      if (!done.accepted) throw new MethodError("rejected", done.problems.join("; "));
      options.changed(params.libraryId);
      return { accepted: true };
    },
  };
}

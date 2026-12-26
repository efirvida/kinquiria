/**
 * The packages the agent suggests for an environment, as a person sees and decides them (ADR-0061, amendment of 2026-12-26).
 * The agent only records them (`package-proposals.ts` in the harness); this is the one place that installs, and only because a
 * person accepted. The window is the only one that can ask for it.
 */
import {
  decidePackageProposal,
  listPackageProposals,
  type PackageProposal,
} from "@kinquiria/harness";
import type { Environments } from "./environments.js";
import { domainAsync, refusal } from "./errors.js";

export interface PackageSuggestionsOptions {
  readonly projectDir: string;
  readonly environments: Pick<Environments, "ready" | "preview" | "add" | "create">;
  /** Who is at the keyboard. */
  readonly person: () => string;
  readonly now: () => Date;
  /** One was decided. */
  readonly changed: () => void;
}

export function createPackageSuggestions(options: PackageSuggestionsOptions) {
  const { projectDir, environments } = options;
  const installing = new Set<string>();

  const waiting = () => listPackageProposals(projectDir).filter(({ state }) => state === "pending");
  function find(id: string): PackageProposal {
    const found = waiting().find((one) => one.id === id);
    if (found === undefined) throw refusal("not_found", "this suggestion does not wait any more");
    return found;
  }
  function decide(id: string, state: "accepted" | "rejected"): void {
    decidePackageProposal(projectDir, id, state, { person: options.person(), now: options.now() });
    options.changed();
  }
  const whatFor = ({ language }: PackageProposal) => (language === undefined ? {} : { language });

  return {
    list: () => ({
      suggestions: waiting().map((one) => ({
        id: one.id,
        environment: one.environment,
        exists: environments.ready(one.environment),
        packages: [...one.packages],
        reason: one.reason,
        ts: one.ts,
        ...whatFor(one),
        ...(installing.has(one.id) ? { installing: true as const } : {}),
      })),
    }),
    preview: ({ id }: { readonly id: string }) =>
      domainAsync(async () => {
        const one = find(id);
        return await environments.preview({
          name: one.environment,
          packages: one.packages,
          ...whatFor(one),
        });
      }),
    accept: ({ id }: { readonly id: string }) =>
      domainAsync(async () => {
        const one = find(id);
        if (installing.has(id)) throw refusal("conflict", "this suggestion is being installed");
        installing.add(id);
        try {
          const { environment: name, packages } = one;
          if (environments.ready(name)) await environments.add({ name, packages });
          else await environments.create({ name, packages, makeDefault: false, ...whatFor(one) });
        } finally {
          installing.delete(id);
        }
        decide(id, "accepted");
        return {};
      }),
    reject: ({ id }: { readonly id: string }) =>
      domainAsync(async () => {
        if (installing.has(find(id).id))
          throw refusal("conflict", "this suggestion is being installed");
        decide(id, "rejected");
        return {};
      }),
  };
}

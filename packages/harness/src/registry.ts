import { type CapabilityManifest, validateCapability } from "@gentle-science/core";

/** What search returns: enough to choose a capability, never the full manifest. */
export interface CapabilitySummary {
  readonly capability: string;
  readonly namespace: string;
  readonly kind: CapabilityManifest["kind"];
  readonly description: string;
  readonly tool?: string;
}

export interface CapabilitySearch {
  readonly query?: string;
  readonly namespace?: string;
}

const FILLER = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "are",
  "into",
  "one",
  "you",
  "can",
  "what",
  "how",
  "does",
  "all",
]);

const byId = (a: { capability: string }, b: { capability: string }) =>
  a.capability < b.capability ? -1 : a.capability > b.capability ? 1 : 0;

/** In-memory index of validated manifests (ARCHITECTURE.md §10.4). Holds no tools and no I/O. */
export class CapabilityRegistry {
  readonly #manifests = new Map<string, CapabilityManifest>();
  readonly #aliases = new Map<string, readonly string[]>();

  register(manifest: CapabilityManifest, aliases: readonly string[] = []): void {
    const problems = validateCapability(manifest);
    if (problems.length > 0) {
      const detail = problems.map(
        (problem) => `${problem.path.replace("$.", "")}: ${problem.message}`,
      );
      throw new Error(`invalid capability manifest: ${detail.join("; ")}`);
    }
    if (this.#manifests.has(manifest.capability)) {
      throw new Error(`capability already registered: ${manifest.capability}`);
    }
    this.#manifests.set(manifest.capability, manifest);
    this.#aliases.set(manifest.capability, [...aliases]);
  }

  /** Namespaces that have at least one capability, sorted. This is all the system prompt names. */
  namespaces(): string[] {
    return [...new Set([...this.#manifests.values()].map((m) => m.namespace))].sort();
  }

  /**
   * Words of the query (3+ letters, filler removed) matched anywhere in id, namespace,
   * description and tool aliases (also with underscores read as separators), ranked by how
   * many match. One word is enough to list a capability; exact tool names rank first.
   */
  search({ query, namespace }: CapabilitySearch = {}): CapabilitySummary[] {
    const words = [
      ...new Set(
        (query?.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []).filter((w) => !FILLER.has(w)),
      ),
    ];
    return [...this.#manifests.values()]
      .filter((m) => namespace === undefined || m.namespace === namespace)
      .map((m) => {
        const aliases = this.#aliases.get(m.capability) ?? [];
        const aliasText = aliases.join(" ");
        const haystack =
          `${m.capability} ${m.namespace} ${m.description} ${aliasText} ${aliasText.replaceAll("_", " ")}`.toLowerCase();
        const exact = aliases.some((alias) => alias.toLowerCase() === query?.trim().toLowerCase());
        return { m, exact, score: words.filter((w) => haystack.includes(w)).length };
      })
      .filter(({ score }) => words.length === 0 || score > 0)
      .sort((x, y) => Number(y.exact) - Number(x.exact) || y.score - x.score || byId(x.m, y.m))
      .map(({ m: { capability, namespace: ns, kind, description } }) => {
        const tool = this.#aliases.get(capability)?.[0];
        return {
          capability,
          namespace: ns,
          kind,
          description,
          ...(tool !== undefined && { tool }),
        };
      });
  }

  describe(capability: string): CapabilityManifest | undefined {
    return this.#manifests.get(capability);
  }
}

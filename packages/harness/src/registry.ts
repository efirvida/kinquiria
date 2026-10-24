import { type CapabilityManifest, validateCapability } from "@gentle-science/core";

/** What search returns: enough to choose a capability, never the full manifest. */
export interface CapabilitySummary {
  readonly capability: string;
  readonly namespace: string;
  readonly kind: CapabilityManifest["kind"];
  readonly description: string;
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

  register(manifest: CapabilityManifest): void {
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
  }

  /** Namespaces that have at least one capability, sorted. This is all the system prompt names. */
  namespaces(): string[] {
    return [...new Set([...this.#manifests.values()].map((m) => m.namespace))].sort();
  }

  /**
   * Words of the query (3+ letters, filler removed) matched anywhere in id, namespace and
   * description, ranked by how many match. One word of the query is enough to list a capability,
   * so a phrase a model writes still finds something; the more words match, the earlier it comes.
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
        const haystack = `${m.capability} ${m.namespace} ${m.description}`.toLowerCase();
        return { m, score: words.filter((w) => haystack.includes(w)).length };
      })
      .filter(({ score }) => words.length === 0 || score > 0)
      .sort((x, y) => y.score - x.score || byId(x.m, y.m))
      .map(({ m: { capability, namespace: ns, kind, description } }) => ({
        capability,
        namespace: ns,
        kind,
        description,
      }));
  }

  describe(capability: string): CapabilityManifest | undefined {
    return this.#manifests.get(capability);
  }
}

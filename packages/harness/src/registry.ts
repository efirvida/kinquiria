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

  /** Case-insensitive text match over id and description, narrowed by namespace; both are optional. */
  search({ query, namespace }: CapabilitySearch = {}): CapabilitySummary[] {
    const needle = query?.toLowerCase();
    return [...this.#manifests.values()]
      .filter((m) => namespace === undefined || m.namespace === namespace)
      .filter(
        (m) =>
          needle === undefined || `${m.capability} ${m.description}`.toLowerCase().includes(needle),
      )
      .map(({ capability, namespace: ns, kind, description }) => ({
        capability,
        namespace: ns,
        kind,
        description,
      }))
      .sort(byId);
  }

  describe(capability: string): CapabilityManifest | undefined {
    return this.#manifests.get(capability);
  }
}

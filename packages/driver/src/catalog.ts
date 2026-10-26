/** The providers Pi knows, read from Pi itself: the app lists what Pi lists and never names a provider. */
export interface CatalogModel {
  id: string;
  name: string;
  contextWindow: number;
}
export interface CatalogEntry {
  id: string;
  name: string;
  /** Pi accepts a stored or environment API key for it. */
  apiKey: boolean;
  /** Pi has a sign-in flow for it; `subscription` says that flow is a paid-plan login. */
  signIn: { subscription: boolean; label: string } | undefined;
  baseUrl: string | undefined;
  /** Set for a plugin provider that is already usable on this machine without a key (for example a login the program it drives holds): what it says it found. */
  ambient?: string;
  models: CatalogModel[];
}

interface PiProvider {
  id: string;
  name: string;
  baseUrl?: string;
  auth: {
    apiKey?: unknown;
    oauth?: { name: string; isSubscription?: boolean; loginLabel?: string };
  };
  getModels(): readonly { id: string; name: string; contextWindow: number }[];
}

// Pi 1.4 does not export its provider list from the coding-agent package; resolve the sibling package it ships.
const allProviders = new URL(
  "../../pi-ai/dist/providers/all.js",
  import.meta.resolve("@earendil-works/pi-coding-agent"),
);
const { builtinProviders } = (await import(allProviders.href)) as {
  builtinProviders(): PiProvider[];
};

export function piProviderCatalog(): CatalogEntry[] {
  return builtinProviders().map((p) => ({
    id: p.id,
    name: p.name,
    apiKey: p.auth.apiKey !== undefined,
    signIn: p.auth.oauth
      ? {
          subscription: p.auth.oauth.isSubscription === true,
          label: p.auth.oauth.loginLabel ?? p.auth.oauth.name,
        }
      : undefined,
    baseUrl: p.baseUrl,
    models: p
      .getModels()
      .map((m) => ({ id: m.id, name: m.name, contextWindow: m.contextWindow })),
  }));
}

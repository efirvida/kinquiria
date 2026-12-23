import { defineConfig } from "@lingui/conf";

/** The sentences of the interface (ADR-0076). English is the source and the key; `pseudo` is made up for the tests. */
export default defineConfig({
  sourceLocale: "en",
  locales: ["en", "es", "pseudo"],
  pseudoLocale: "pseudo",
  fallbackLocales: { pseudo: "en" },
  catalogs: [{ path: "src/renderer/i18n/locales/{locale}", include: ["src/renderer"] }],
  experimental: { runtimeMacro: true },
} as Parameters<typeof defineConfig>[0]);

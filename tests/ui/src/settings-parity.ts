import type { LibraryApp } from "./library-app.ts";

/**
 * settings-models.html draws two rows as overridden: Writing (Claude Opus 5.5, thinking high) and Code verification
 * (Claude Opus 5.5), both sitting on a default of Claude Sonnet 5.5. A row is overridden only when this project's choice
 * differs from the user's default, so the user default is set first and the project's choice after it.
 */
export async function seedSettingsModelsParity(app: LibraryApp): Promise<void> {
  const sonnet = { provider: "anthropic", id: "claude-sonnet", family: "claude" };
  const opus = { provider: "anthropic", id: "claude-opus", family: "claude" };
  for (const kind of ["writing", "code_verification"])
    await app.call("routing.set", { scope: "user", kind, model: sonnet, thinking: "medium" });
  await app.call("routing.set", { scope: "project", kind: "writing", model: opus, thinking: "high" });
  await app.call("routing.set", { scope: "project", kind: "code_verification", model: opus });
}

/**
 * settings-appearance.html and its two states (ADR-0065): #large is 150 % and 24 px; #classics has every classic scheme
 * installed and Dracula chosen. Appearance is personal, so these are user settings.
 */
export async function seedSettingsAppearanceParity(app: LibraryApp, state: "default" | "large" | "classics"): Promise<void> {
  const set = (key: string, value: string | number) => app.call("settings.set", { scope: "user", key, value });
  if (state === "large") {
    await set("appearance.interfaceScale", 150);
    await set("appearance.editorFontSize", 24);
  }
  if (state === "classics") {
    await set("appearance.installedSchemes", "dark-plus,monokai,solarized-dark,solarized-light,dracula,github-dark,github-light");
    await set("appearance.editorScheme", "dracula");
  }
}

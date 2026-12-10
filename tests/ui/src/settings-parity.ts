import { chmod, mkdir, truncate, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { binOf } from "./manuscript-build-fake.ts";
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

/**
 * settings-latex.html#found draws a computer with TeX Live 2025: pdfLaTeX, XeLaTeX, LuaLaTeX and BibTeX found, latexmk and Biber not.
 * The server's PATH is one directory, so those four are stand-ins that state their version as the real tools do; #none and #steps
 * draw a computer with no LaTeX, so the directory stays empty.
 */
export async function seedLatexParity(app: LibraryApp, state: "found" | "none" | "managed"): Promise<void> {
  const bin = binOf(app);
  await mkdir(bin, { recursive: true });
  if (state === "none") return;
  if (state === "managed") {
    // The Tectonic the application keeps: fetched from the stand-in release, with a package cache of some size.
    const { taskId } = (await app.call("manuscript.tectonic.download", { consent: true })) as { taskId: string };
    for (let attempt = 0; attempt < 400; attempt++) {
      const { tasks } = (await app.call("tasks.list", {})) as { tasks: { id: string; state: string }[] };
      const task = tasks.find((candidate) => candidate.id === taskId);
      if (task?.state === "done") break;
      if (task !== undefined && task.state !== "queued" && task.state !== "running") throw new Error(`the Tectonic fetch ended ${task.state}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const report = (await app.call("manuscript.toolchain", {})) as { managed?: { cacheDir: string } };
    await mkdir(report.managed?.cacheDir as string, { recursive: true });
    // A cache of 42 MB: a sparse file, so no disk is used.
    const index = join(report.managed?.cacheDir as string, "bundle-index");
    await writeFile(index, "");
    await truncate(index, 42_000_000);
    return;
  }
  const says: Record<string, string> = {
    pdflatex: "pdfTeX 3.141592653-2.6-1.40.27 (TeX Live 2025)",
    xelatex: "XeTeX 3.141592653-2.6-0.999996 (TeX Live 2025)",
    lualatex: "This is LuaTeX, Version 1.22.0 (TeX Live 2025)",
    bibtex: "BibTeX 0.99d (TeX Live 2025)",
  };
  for (const [name, line] of Object.entries(says)) {
    await writeFile(join(bin, name), `#!/bin/sh\necho "${line}"\n`);
    await chmod(join(bin, name), 0o755);
  }
}

/** settings-latex.html#found&g=installed: LTeX+ kept by the application, fetched from the stand-in release the way a person does. */
export async function seedGrammarParity(app: LibraryApp): Promise<void> {
  const { taskId } = (await app.call("manuscript.ltex.download", { consent: true })) as { taskId: string };
  for (let attempt = 0; attempt < 400; attempt++) {
    const { tasks } = (await app.call("tasks.list", {})) as { tasks: { id: string; state: string }[] };
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (task?.state === "done") {
      // The stand-in release holds no language module; the real one holds one per language. The five the mockup lists are put in lib/.
      const { path } = (await app.call("manuscript.ltex.status", {})) as { path: string };
      for (const module of ["en", "es", "fr", "de", "pt"]) await writeFile(join(dirname(path), "..", "lib", `language-${module}-6.8.jar`), "");
      return;
    }
    if (task !== undefined && task.state !== "queued" && task.state !== "running") throw new Error(`the LTeX+ fetch ended ${task.state}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the LTeX+ fetch did not finish");
}

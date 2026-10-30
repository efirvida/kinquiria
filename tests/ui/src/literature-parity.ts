import { copyFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LibraryApp } from "./library-app.ts";

/**
 * Add only the data that the Literature mockups need beyond the shared app fixture.
 * Call from parity/visual tests only; ordinary UI tests retain the small default project.
 */
export async function seedLiteratureParity(
  app: LibraryApp,
  options: { includeImport?: boolean } = {},
): Promise<void> {
  const personal = await app.call("library.create", {
    id: "personal-notes",
    name: "personal",
    root: join(app.fixture.projectDir, "libs", "personal-notes"),
  }) as { root: string };
  await app.call("library.register", { root: personal.root });

  const archive = await app.call("library.create", {
    id: "archive-2019",
    name: "archive-2019",
    root: join(app.fixture.projectDir, "libs", "archive-2019"),
  }) as { root: string };
  await app.call("library.register", { root: archive.root });

  // Preserve the registry entry but make the project-path member honestly unavailable.
  await rm(personal.root, { recursive: true, force: true });
  await app.call("library.path.save", {
    resolution: ["thesis", "lab-shared", "personal-notes"],
    policies: { "lab-shared": { read_only: true, share: "group" } },
  });

  if (!options.includeImport) return;

  // The default fixture has six PDFs and one non-PDF. Add 45 unique PDFs, a second
  // known-by-content copy, and three non-PDFs: the mockup's preview is 52 / 2 / 4.
  await app.bigFolder("papers", 45);
  copyFileSync(join(app.fixture.papers, "known.pdf"), join(app.fixture.papers, "known-copy.pdf"));
  for (let index = 1; index <= 3; index++) {
    await writeFile(join(app.fixture.papers, `parity-notes-${index}.txt`), `Parity fixture note ${index}.\n`);
  }
}

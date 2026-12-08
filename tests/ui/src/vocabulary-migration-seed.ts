import { layoutPath } from "@kinquiria/workbench-server";
import { importBibliography } from "./bibliography-seed.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LibraryApp } from "./library-app.ts";

const TS = "2026-10-28T12:00:00.000Z";

/**
 * A legacy project vocabulary, seeded as packages/workbench-server/src/vocabulary-migration.test.ts seeds it:
 * a bound concept whose "ghost" form no library holds, so one record stays in the project.
 * Shared by the migration journey and the parity fixture of the Keywords screen in its migration state.
 */
export async function seedLegacyVocabulary(app: LibraryApp): Promise<void> {
  writeFileSync(
    join(app.fixture.projectDir, "migrate.bib"),
    "@article{m, title={Migration}, doi={10.5555/migrate}, keywords={fem; finite element method; fatigue}}",
  );
  await importBibliography(app, "migrate.bib", "thesis");
  mkdirSync(layoutPath(app.fixture.projectDir, "vocabulary"), { recursive: true });
  writeFileSync(
    layoutPath(app.fixture.projectDir, "vocabulary", "concepts.jsonl"),
    `${JSON.stringify({
      type: "concept.bound",
      conceptId: "C-0001",
      preferredLabel: "Finite element method",
      forms: ["fem", "finite element method", "ghost"],
      approvedBy: "human:grace",
      ts: TS,
    })}\n`,
  );
}

import { importBibliography } from "./bibliography-seed.ts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { proposeThemesInLibrary } from "../../../packages/harness/dist/index.js";
import { libraryDir } from "./keyword-parity.ts";
import type { LibraryApp } from "./library-app.ts";

interface Seeded {
  readonly key: string;
  readonly title: string;
  readonly author: string;
  readonly year: number;
  readonly keywords: string;
  readonly abstract: string;
}

const SOURCES: readonly Seeded[] = [
  { key: "th-1", title: "Scarf joints in wind blades", author: "Okonkwo, A.", year: 2019, keywords: "finite element method, fem", abstract: "A finite element model of the scarf joint predicts the peel stress at the taper tip before any test." },
  { key: "th-2", title: "Mesh density for cohesive elements", author: "Sato, K.", year: 2021, keywords: "finite element method", abstract: "We compare finite element meshes of increasing density for cohesive elements in explicit dynamics." },
  { key: "th-3", title: "Surrogates for damage laws", author: "Ibrahim, N.", year: 2022, keywords: "fem", abstract: "A surrogate model replaces repeated FEM runs during the calibration of the damage law." },
  { key: "th-4", title: "Cohesive laws and double cantilever tests", author: "Nakamura, H.", year: 2020, keywords: "finite element method", abstract: "The law is implemented in a finite-element code and checked against double cantilever beam tests." },
  { key: "th-5", title: "Monopile fatigue in shallow water", author: "Ledesma, R.", year: 2022, keywords: "monopile foundation", abstract: "Fatigue damage at the monopile foundation weld is dominated by the wave spectrum in shallow water." },
  { key: "th-6", title: "Monopile foundation fatigue under combined wind and wave loading", author: "Hartmann, T.", year: 2023, keywords: "monopile foundation", abstract: "Combined loading is applied to a monopile model." },
];

/**
 * Two theme proposals of the agent, as keyword-review.html draws them: "Finite element modelling" (four quotes, top level)
 * and "Fixed-foundation fatigue" (two quotes, under `parentThemeId` when the library has that theme). Written the way the
 * agent's tool writes them, so each quote is checked against its source.
 */
export async function seedThemeProposals(app: LibraryApp, options: { parentThemeId?: string; model?: string } = {}): Promise<void> {
  const entry = (s: Seeded) => `@article{${s.key},\n  title={${s.title}},\n  author={${s.author}},\n  year={${s.year}},\n  doi={10.5555/${s.key}},\n  keywords={${s.keywords}},\n  abstract={${s.abstract}}\n}`;
  await writeFile(join(app.fixture.projectDir, "theme-seed.bib"), SOURCES.map(entry).join("\n\n"));
  await importBibliography(app, "theme-seed.bib", "thesis");
  const { rows } = (await app.call("library.sources", { limit: 200 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (key: string) => rows.find((row) => row.title === SOURCES.find((s) => s.key === key)?.title)?.qualifiedRef ?? "";
  const quote = (key: string) => ({ ref: ref(key), field: "abstract", quote: SOURCES.find((s) => s.key === key)?.abstract ?? "" });
  const outcome = await proposeThemesInLibrary(
    {
      workspace: app.fixture.projectDir,
      libraryRoot: libraryDir(app),
      proposals: [
        {
          name: "Finite element modelling",
          definition: "Finite element models of bonded joints and blades: meshing, element formulations and the calibration of the model against a test.",
          includes: ["finite element method", "fem"],
          rationale: "Two keywords name the same method, but no theme collects them.",
          evidence: [quote("th-1"), quote("th-2"), quote("th-3"), quote("th-4")],
        },
        {
          name: "Fixed-foundation fatigue",
          ...(options.parentThemeId === undefined ? {} : { parentThemeId: options.parentThemeId }),
          definition: "Fatigue of turbines on fixed foundations, such as monopiles, under wave and wind loading.",
          includes: ["monopile foundation"],
          rationale: "Four sources use “monopile foundation” in the abstract.",
          evidence: [quote("th-5"), quote("th-6")],
        },
      ],
    },
    { model: options.model ?? "claude-haiku-5-5" },
  );
  if (outcome.rejected.length > 0) throw new Error(`theme proposals refused: ${JSON.stringify(outcome.rejected)}`);
}

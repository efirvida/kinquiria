import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ADOPTED_LAYOUT, createFixtureProject, LEGACY_LAYOUT } from "@kinquiria/workbench-server";

const ENTRIES = Object.keys(ADOPTED_LAYOUT) as (keyof typeof ADOPTED_LAYOUT)[];
const text = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);

/**
 * The demo project as the application wrote it before ADR-0067. `createFixtureProject` writes the adopted layout;
 * every entry is moved back to its `LEGACY_LAYOUT` path, and the paths that name the moved folders are written back
 * the way the old application wrote them (the descriptor's, a map's note nodes, a note's relative link to a kept
 * figure). A kept figure, its record and a note that embeds it are added, so the old layout has all of them.
 */
export async function legacyTwin(dir: string, now: () => Date, name = "project"): Promise<string> {
  const fixture = await createFixtureProject(dir, { now });
  const root = name === "project" ? fixture.projectDir : join(dir, name);
  if (root !== fixture.projectDir) renameSync(fixture.projectDir, root);
  // A kept figure with its record beside it, and a note that embeds it, in the new layout first.
  mkdirSync(join(root, ADOPTED_LAYOUT.keptOutputs), { recursive: true });
  writeFileSync(join(root, ADOPTED_LAYOUT.keptOutputs, "fit.png"), "PNG");
  mkdirSync(join(root, ADOPTED_LAYOUT.keptOutputRecords), { recursive: true });
  writeFileSync(
    join(root, ADOPTED_LAYOUT.keptOutputRecords, "fit.artifact.json"),
    `${JSON.stringify({ schemaVersion: 1, name: "fit", file: "fit.png", kind: "figure", mime: "image/png", bytes: 3 })}\n`,
  );
  writeFileSync(join(root, ADOPTED_LAYOUT.notes, "kept-figure.md"), "# Fit\n\n![fit](../kept-outputs/files/fit.png)\n");

  const moved: [string, string][] = [];
  for (const entry of ENTRIES) {
    if (entry === "applicationFolder") continue;
    const from = join(root, ADOPTED_LAYOUT[entry]);
    const to = join(root, LEGACY_LAYOUT[entry]);
    if (from === to || !existsSync(from)) continue;
    mkdirSync(dirname(to), { recursive: true });
    if (entry === "keptOutputRecords") {
      // The records sat beside the kept files, in the folder the person owns.
      for (const name of readdirSync(from)) renameSync(join(from, name), join(to, name));
      rmdirSync(from);
    } else renameSync(from, to);
    moved.push([ADOPTED_LAYOUT[entry], LEGACY_LAYOUT[entry]]);
  }
  // What else was in the application's folder was `.workbench/<name>`.
  const hidden = join(root, ADOPTED_LAYOUT.applicationFolder);
  if (existsSync(hidden)) {
    for (const name of readdirSync(hidden)) {
      mkdirSync(join(root, LEGACY_LAYOUT.applicationFolder), { recursive: true });
      renameSync(join(hidden, name), join(root, LEGACY_LAYOUT.applicationFolder, name));
    }
    rmdirSync(hidden);
  }
  // Write the paths back as the old layout wrote them, longest first.
  const back = (value: string) =>
    [...moved].sort((a, b) => b[0].length - a[0].length).reduce((out, [adopted, legacy]) => out.replaceAll(adopted, legacy), value);
  const files = [join(root, LEGACY_LAYOUT.projectFile), join(root, fixture.map)];
  for (const file of files) {
    const original = text(file);
    if (original !== undefined) writeFileSync(file, back(original));
  }
  const notes = join(root, LEGACY_LAYOUT.notes);
  for (const name of readdirSync(notes)) {
    const file = join(notes, name);
    writeFileSync(file, readFileSync(file, "utf8").replaceAll("../kept-outputs/files/", "../artifacts/"));
  }
  return root;
}

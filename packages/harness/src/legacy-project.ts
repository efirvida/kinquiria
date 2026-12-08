import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { LAYOUT_ENTRIES, LEGACY_LAYOUT, VOCABULARY_ARCHIVE_PREFIX } from "@kinquiria/core";

const DESCRIPTOR = `# Hand-written comment
schema: kinquiria.project/1
project: { id: wing, title: Wing study }
locations:
  notes: { path: notes, description: The notes }
  ledger: { path: ledger }
  notebooks: { path: analysis }
  maps: { path: maps }
libraries:
  - { id: default, root: library }
  - { id: shared, root: ../outside/shared }
`;

const put = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/**
 * A project as the application wrote it before ADR-0067, built from the legacy table: every entry, each with
 * something in it, and beside them what the person owns (notebooks, data, a manuscript, a map that names notes, a
 * folder with spaces and non-Latin letters, a link). The migration's tests and its rehearsal on a real app use it,
 * so that what "an old project" is has one definition.
 *
 * `options.absolute`: the project's library registry names the default library by absolute path (otherwise relative).
 * `options.person: false` leaves out the person's own files.
 */
export function writeLegacyProject(
  root: string,
  options: { person?: boolean; absolute?: boolean } = {},
): void {
  for (const entry of LAYOUT_ENTRIES) {
    const path = LEGACY_LAYOUT[entry];
    if (entry === "applicationFolder" || entry === "keptOutputs" || entry === "keptOutputRecords")
      continue;
    if (entry === "projectFile") put(root, path, DESCRIPTOR);
    else if (entry === "libraryRegistry")
      put(
        root,
        path,
        `${JSON.stringify(
          {
            libraries: [
              { id: "default", root: options.absolute ? join(root, "library") : "../library" },
              { id: "shared", root: "/elsewhere/shared" },
            ],
          },
          null,
          2,
        )}\n`,
      );
    else if (extname(path) !== "") put(root, path, `{"entry":"${entry}"}\n`);
    else put(root, `${path}/${entry}.txt`, `${entry}\n`);
  }
  put(root, "notes/ünï note.md", "A note.\n\n![fit](../artifacts/fit.png)\n");
  put(
    root,
    "notes/a.md",
    [
      "# A",
      "![kept](../artifacts/fit.png) and [run](../analysis/run.ipynb) and [spaced](../my%20work/read%20me.md#top)",
      "[web](https://example.org/x) [here](#a) [sibling](b.md) [abs](/etc/hosts)",
      "[ref]: ../artifacts/fit.png",
      "",
    ].join("\n"),
  );
  put(root, "notes/b.md", "B\n");
  put(root, "artifacts/fit.png", "PNG");
  put(root, "artifacts/fit.artifact.json", '{"file":"fit.png"}\n');
  put(root, `${VOCABULARY_ARCHIVE_PREFIX}20260101/concepts.jsonl`, "{}\n");
  if (options.person !== false) {
    put(root, "analysis/run.ipynb", "{}\n");
    put(root, "data/x.csv", "a,b\n1,2\n");
    put(root, "manuscript/main.tex", "\\documentclass{article}\n");
    put(root, "my work/read me.md", "mine\n");
    put(root, "my work/ünï ñame/ünï.txt", "mine too\n");
    put(
      root,
      "maps/m.canvas",
      `${JSON.stringify(
        {
          nodes: [
            { id: "1", type: "file", file: "notes/a.md", x: 0, y: 0, width: 1, height: 1 },
            { id: "2", type: "file", file: "notes/ünï note.md", x: 0, y: 0, width: 1, height: 1 },
            { id: "3", type: "text", text: "see notes/a.md", x: 0, y: 0, width: 1, height: 1 },
            { id: "4", type: "file", file: "analysis/run.ipynb", x: 0, y: 0, width: 1, height: 1 },
          ],
          edges: [],
        },
        null,
        "\t",
      )}\n`,
    );
    symlinkSync("analysis", join(root, "shortcut"));
  }
}

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/** A project as ADR-0067 d.2 defines it: a folder with the descriptor in the application's hidden folder. */
export function makeProject(path: string): string {
  mkdirSync(join(path, ".kinquiria"), { recursive: true });
  writeFileSync(
    join(path, ".kinquiria", "project.yaml"),
    `schema: kinquiria.project/1\nproject:\n  id: ${basename(path).toLowerCase()}-0001\n  title: ${basename(path)}\n`,
  );
  return path;
}

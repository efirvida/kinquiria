/** Which folder of the page can use which: what a view and a viewer both need is in none of the two. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { test } from "node:test";

const RENDERER = join(import.meta.dirname, "../src/renderer");
/** The pages know everything; a viewer knows what is under it; the rest knows neither a page nor a viewer. */
const NEVER: Readonly<Record<string, readonly string[]>> = {
  viewers: ["views"],
  ui: ["views", "viewers"],
  bridge: ["views", "viewers"],
  outputs: ["views", "viewers"],
  pdf: ["views", "viewers"],
  setup: ["views", "viewers"],
  appearance: ["views", "viewers"],
  languages: ["views", "viewers"],
};

test("no shared folder of the page uses a view, and no viewer does", () => {
  const wrong = Object.entries(NEVER).flatMap(([folder, never]) =>
    readdirSync(join(RENDERER, folder), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) => {
        const file = join(folder, name);
        const text = readFileSync(join(RENDERER, file), "utf8");
        return [...text.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)].flatMap(
          ([, path = ""]) => {
            const target = normalize(join(dirname(file), path));
            return never.includes(target.split(sep)[0] ?? "") ? [`${file} uses ${target}`] : [];
          },
        );
      }),
  );
  assert.deepEqual(wrong, []);
});

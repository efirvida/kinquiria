import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, it } from "node:test";
import { FORMAT_IDS } from "@kinquiria/formats";
import { VIEWERS, viewerFor, viewersFor } from "../src/renderer/viewers/index.ts";

const root = resolve(import.meta.dirname, "../src/renderer");
const viewersDir = join(root, "viewers");
/** The viewers that are a page of the application: Files loads the reader of the Library for a PDF (ADR-0056). */
const PAGES = ["pdf"];

describe("the viewer registry", () => {
  it("has unique ids", () => {
    const ids = VIEWERS.map((viewer) => viewer.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("has a viewer for every format", () => {
    for (const format of FORMAT_IDS)
      assert.ok(viewersFor(format).length > 0, `no viewer for ${format}`);
  });

  it("names the formats of every viewer", () => {
    for (const viewer of VIEWERS) {
      assert.ok(viewer.formats.length > 0, `${viewer.id} names no format`);
      assert.equal(viewer.load === undefined, PAGES.includes(viewer.id), viewer.id);
      for (const format of viewer.formats) assert.ok(FORMAT_IDS.includes(format));
    }
  });

  it("breaks ties of priority by id, the same way every time", () => {
    for (const format of FORMAT_IDS) {
      const chosen = viewersFor(format);
      for (let at = 1; at < chosen.length; at++) {
        const [before, after] = [chosen[at - 1], chosen[at]];
        assert.ok(before && after);
        assert.ok(
          before.priority > after.priority ||
            (before.priority === after.priority && before.id < after.id),
          `${format}: ${before.id} before ${after.id}`,
        );
      }
      assert.equal(viewerFor(format).id, chosen[0]?.id);
    }
    assert.deepEqual(
      viewersFor("csv").map((viewer) => viewer.id),
      [...viewersFor("csv")].map((viewer) => viewer.id),
    );
  });

  it("lets a preferred viewer win only when it can open the format", () => {
    assert.equal(viewerFor("csv", "csv").id, "csv");
    assert.equal(viewerFor("csv", "image").id, viewerFor("csv").id);
    assert.equal(viewerFor("csv", "unknown").id, viewerFor("csv").id);
  });
});

/** Every `.ts` and `.tsx` file under a folder. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

/** The specifiers a file imports or re-exports, static and dynamic. */
function specifiers(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const found: string[] = [];
  for (const match of source.matchAll(
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g,
  ))
    found.push(match[1] as string);
  return found;
}

describe("the import graph of the viewers", () => {
  const folders = readdirSync(viewersDir).filter((name) =>
    statSync(join(viewersDir, name)).isDirectory(),
  );

  it("has one folder per viewer, plus shared", () => {
    for (const { id } of VIEWERS)
      assert.equal(folders.includes(id), !PAGES.includes(id), `the folder of ${id}`);
    for (const folder of folders)
      assert.ok(folder === "shared" || VIEWERS.some((viewer) => viewer.id === folder), folder);
  });

  it("never imports another viewer or anything of views/files", () => {
    for (const folder of folders) {
      for (const file of sources(join(viewersDir, folder))) {
        for (const specifier of specifiers(file)) {
          if (!specifier.startsWith(".")) continue;
          const target = resolve(dirname(file), specifier);
          const inside = relative(viewersDir, target).split(sep);
          if (inside[0] !== "..") {
            const owner = inside[0] as string;
            assert.ok(
              owner === folder || owner === "shared" || /^(types|index)(\.tsx?)?$/.test(owner),
              `${relative(root, file)} imports ${specifier}`,
            );
          }
          assert.ok(
            relative(join(root, "views", "files"), target).startsWith(".."),
            `${relative(root, file)} imports ${specifier} from the host`,
          );
        }
      }
    }
  });

  it("is never imported by index or types, except lazily", () => {
    for (const name of ["index.ts", "types.ts"]) {
      const source = readFileSync(join(viewersDir, name), "utf8");
      for (const match of source.matchAll(/^import\s(?!type)[^;]*from\s+["']\.\//gm))
        assert.fail(`${name} imports a viewer eagerly: ${match[0]}`);
    }
  });
});

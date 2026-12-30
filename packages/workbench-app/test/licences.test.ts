import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { componentsOf, packageOf, withDependencies } from "../scripts/licences.ts";
import { componentsWith, noticesOf } from "../src/renderer/views/settings/components.ts";

test("the components are those a package needs, each text once, and one with no text is listed too", () => {
  const root = mkdtempSync(join(tmpdir(), "kq-licences-"));
  try {
    const make = (path: string, read: object, files: Record<string, string> = {}) => {
      const folder = join(root, path);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "package.json"), JSON.stringify(read));
      for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    };
    make(".", { name: "@kinquiria/app", dependencies: { a: "1", b: "1" } });
    make(
      "node_modules/a",
      { name: "a", version: "1.0.0", license: "MIT", dependencies: { c: "2" } },
      { LICENSE: "The text" },
    );
    make(
      "node_modules/a/node_modules/c",
      { name: "c", version: "2.0.0", licenses: [{ type: "MIT" }, { type: "ISC" }] },
      { "LICENSE.md": "The text", NOTICE: "And a notice" },
    );
    make(
      "node_modules/b",
      {
        name: "b",
        version: "1.0.0",
        license: "MIT",
        optionalDependencies: { "for-another-system": "1" },
      },
      { "licence.txt": "The text" },
    );
    make("node_modules/d", { name: "d", version: "3.0.0", license: "0BSD" });
    make(
      "node_modules/e",
      { name: "e", version: "1.0.0", license: "MIT OR Apache" },
      { "README.md": "# e\n\nWords\n\n## License\n\nMIT © Ana\n\n## More\n" },
    );
    const found = componentsOf([...withDependencies(root), join(root, "node_modules/d")]);
    const [bare] = componentsOf([join(root, "node_modules/e")]).texts;
    assert.match(
      bare ?? "",
      /^## License\n\nMIT © Ana\n\nMIT License\n\nPermission is hereby granted/,
    );
    assert.deepEqual(found, {
      texts: ["The text", "The text\n\nAnd a notice"],
      all: [
        { name: "a", version: "1.0.0", licence: "MIT", text: 0 },
        { name: "b", version: "1.0.0", licence: "MIT", text: 0 },
        { name: "c", version: "2.0.0", licence: "MIT OR ISC", text: 1 },
        { name: "d", version: "3.0.0", licence: "0BSD" },
      ],
    });
    assert.deepEqual(
      componentsWith(found.all, " isc C").map(({ name }) => name),
      ["c"],
    );
    const file = noticesOf(found);
    assert.match(file, /^a 1\.0\.0 \(MIT\)\nb 1\.0\.0 \(MIT\)\n\nThe text\n/);
    assert.match(file, /d 3\.0\.0 \(0BSD\)\n$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A path as this system writes it. */
const here = (path: string): string => path.split("/").join(sep);

test("the package of a module of the bundle", () => {
  assert.equal(
    packageOf("/w/node_modules/.pnpm/k@1/node_modules/@x/k/dist/a.js?v=1"),
    here("/w/node_modules/.pnpm/k@1/node_modules/@x/k"),
  );
  assert.equal(packageOf("\0/w/node_modules/react/index.js"), here("/w/node_modules/react"));
  assert.equal(packageOf("/w/src/main.tsx"), undefined);
});

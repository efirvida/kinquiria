import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(resolve(app, path), "utf8");

test("the package carries the product name from product.ts, and its pieces are the ones T2.3 settled", () => {
  const name = /PRODUCT_NAME = "([^"]+)"/.exec(read("src/renderer/product.ts"))?.[1];
  const config = read("electron-builder.yml");
  assert.equal(/^productName: (.+)$/m.exec(config)?.[1], name);
  // Loose files: the kernel worker, sqlite-vec and libvips are found by paths no archive can serve (see the config).
  assert.match(config, /^asar: false$/m);
  const manifest = JSON.parse(read("package.json")) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  assert.ok(
    manifest.devDependencies["electron-builder"],
    "electron-builder is a devDependency of the app",
  );
  assert.equal(
    manifest.dependencies.electron,
    undefined,
    "electron must stay a devDependency for electron-builder",
  );
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), [
    "@kinquiria/core",
    "@kinquiria/formats",
    "@kinquiria/library",
    "@kinquiria/workbench-server",
  ]);
});

test("Linux gets one file for every distribution (owner, 2026-12-24)", () => {
  const linux = /^linux:\n((?: .*\n)+)/m.exec(read("electron-builder.yml"))?.[1] ?? "";
  assert.deepEqual(
    [...linux.matchAll(/^ {4}- target: (.+)$/gm)].map(([, name]) => name),
    ["AppImage"],
  );
});

test("IBM Plex comes from the package's own files, with the mockups' weights and no network address", () => {
  const css = read("src/renderer/fonts/fonts.css");
  assert.doesNotMatch(css, /https?:|\/\/fonts\./);
  const faces = [
    ...css.matchAll(/font-family: "([^"]+)"; font-style: (\w+); font-weight: (\d+)/g),
  ].map((face) => `${face[1]} ${face[3]} ${face[2]}`);
  for (const family of ["IBM Plex Sans", "IBM Plex Mono"])
    for (const face of ["400 normal", "500 normal", "600 normal", "400 italic"])
      assert.ok(faces.includes(`${family} ${face}`), `${family} ${face}`);
  for (const face of ["400 normal", "600 normal", "400 italic"])
    assert.ok(faces.includes(`IBM Plex Serif ${face}`), `IBM Plex Serif ${face}`);
  for (const [, file] of css.matchAll(/url\("([^"]+\.woff2)"\)/g))
    assert.ok(existsSync(resolve(app, "src/renderer/fonts", file as string)), `${file} exists`);
});

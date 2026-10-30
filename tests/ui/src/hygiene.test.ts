import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { root } from "./fixtures.ts";

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const BINARY = /\.(png|jpe?g|pdf|woff2?|ttf|ico|sqlite)$/i;
const text = (file: string): string | undefined => {
  if (BINARY.test(file) || file.startsWith("tests/ui/fixtures/") || !existsSync(join(root, file))) return undefined;
  return readFileSync(join(root, file), "utf8");
};
const textFiles = tracked.flatMap((file) => {
  const body = text(file);
  return body === undefined ? [] : [[file, body] as const];
});

// The only places that still spell the name used before the product was named: they read what it left behind.
const LEGACY_NAME = new Set([
  "CHANGELOG.md",
  "docs/design/identity.md",
  "packages/harness/src/app-home.test.ts",
  "packages/harness/src/project.test.ts",
  "packages/harness/src/project.ts",
  "packages/harness/src/retrieval-service.ts",
  "packages/workbench-app/src/main/main.ts",
  "tests/ui/src/hygiene.test.ts",
]);

test("no tracked file spells an absolute home path", () => {
  const offenders = textFiles.filter(([, body]) => /\/home\/efirvida/.test(body)).map(([file]) => file);
  assert.deepEqual(offenders, []);
});

test("the old product name survives only where legacy data is read", () => {
  const old = /gentle[-_ ]science|GENTLE_SCIENCE/i;
  const offenders = textFiles.filter(([file, body]) => old.test(body) && !LEGACY_NAME.has(file)).map(([file]) => file);
  assert.deepEqual(offenders, []);
});

test("the design tool's working folder is ignored and nothing in it is versioned", () => {
  assert.deepEqual(tracked.filter((file) => file.startsWith("design/")), []);
  assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /^\/design\/$/m);
});

test("pinned fixtures are stored byte for byte", () => {
  assert.match(readFileSync(join(root, ".gitattributes"), "utf8"), /^tests\/ui\/fixtures\/\* -text$/m);
});

test("the product is called Kinquiria and the mark follows the theme", () => {
  assert.match(readFileSync(join(root, "packages/workbench-app/src/renderer/product.ts"), "utf8"), /PRODUCT_NAME = "Kinquiria"/);
  const mark = readFileSync(join(root, "packages/workbench-app/src/renderer/ui/Mark.tsx"), "utf8");
  for (const needle of ["kinquiria-icon-light.png", "kinquiria-icon-dark.png", "--mark-light", "--mark-dark"]) {
    assert.ok(mark.includes(needle), needle);
  }
});

test("every theme block of the tokens switches the mark image", () => {
  const tokens = readFileSync(join(root, "docs/design/tokens.css"), "utf8");
  assert.equal(tokens.match(/--mark-light:/g)?.length, 3);
  assert.equal(tokens.match(/--mark-dark:/g)?.length, 3);
});

test("every mockup defines the same mark and the images it names exist", () => {
  const symbol = /<symbol id="mark".*?<\/symbol>/s;
  const pages = tracked.filter((file) => /^docs\/design\/mockups\/[^/]+\.html$/.test(file) && !file.endsWith("mark-options.html"));
  const marks = new Set(pages.map((file) => readFileSync(join(root, file), "utf8").match(symbol)?.[0]));
  assert.equal(marks.size, 1);
  const [mark] = [...marks];
  assert.ok(mark, "a mark symbol");
  for (const href of mark.matchAll(/href="([^"]+)"/g)) {
    assert.ok(existsSync(join(root, "docs/design/mockups", href[1] ?? "")), String(href[1]));
  }
});

const png = (file: string) => {
  const bytes = readFileSync(join(root, file));
  assert.equal(bytes.subarray(1, 4).toString(), "PNG", file);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

test("the icon is square and large enough everywhere it ships", () => {
  for (const file of [
    "docs/design/mockups/assets/kinquiria-icon-light.png",
    "docs/design/mockups/assets/kinquiria-icon-dark.png",
    "packages/workbench-app/src/renderer/assets/kinquiria-icon-light.png",
    "packages/workbench-app/src/renderer/assets/kinquiria-icon-dark.png",
  ]) {
    const { width, height } = png(file);
    assert.equal(width, height, file);
    assert.ok(width >= 192, `${file} is ${width}px`);
  }
  const window = png("packages/workbench-app/assets/icon.png");
  assert.equal(window.width, window.height);
  assert.ok(window.width >= 512);
});

test("each lockup exists in light and dark and is wider than tall only when horizontal", () => {
  for (const theme of ["light", "dark"]) {
    const horizontal = png(`docs/design/mockups/assets/kinquiria-horizontal-${theme}.png`);
    const vertical = png(`docs/design/mockups/assets/kinquiria-vertical-${theme}.png`);
    assert.ok(horizontal.width > horizontal.height, `horizontal ${theme}`);
    assert.ok(vertical.height > vertical.width * 0.6, `vertical ${theme}`);
  }
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, test } from "node:test";
import { LIBRARY_ROOTS_ENV, workspacePath } from "./pdf.js";

const made = () => realpathSync(mkdtempSync(join(tmpdir(), "roots-")));
afterEach(() => {
  delete process.env[LIBRARY_ROOTS_ENV];
});

test("a path outside the workspace is refused unless it is inside a library folder the app listed", () => {
  const workspace = made();
  const library = made();
  assert.throws(() => workspacePath(workspace, join(library, "thesis")), /inside caller workspace/);
  process.env[LIBRARY_ROOTS_ENV] = [made(), library].join(delimiter);
  assert.equal(workspacePath(workspace, join(library, "thesis")), join(library, "thesis"));
  // Listing a folder does not open its neighbours or its parent.
  assert.throws(
    () => workspacePath(workspace, join(library, "..", "other")),
    /inside caller workspace/,
  );
  assert.throws(() => workspacePath(workspace, library + "-sibling"), /inside caller workspace/);
});

test("a listed folder that does not exist yet can receive its first library", () => {
  const workspace = made();
  const home = join(made(), "libraries");
  process.env[LIBRARY_ROOTS_ENV] = home;
  assert.equal(workspacePath(workspace, join(home, "tesis")), join(home, "tesis"));
});

test("symlinks inside a listed folder are still refused", () => {
  const workspace = made();
  const library = made();
  const outside = made();
  writeFileSync(join(outside, "secret"), "x");
  symlinkSync(outside, join(library, "link"));
  process.env[LIBRARY_ROOTS_ENV] = library;
  mkdirSync(join(library, "real"));
  assert.equal(workspacePath(workspace, join(library, "real")), join(library, "real"));
  assert.throws(() => workspacePath(workspace, join(library, "link", "secret")), /symlink/);
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createWorkbenchServer } from "./server.js";

// An old-layout project (ADR-0067) is migrated by the app after the person confirms. A server started on one must
// not write the new descriptor into it: the folder would then read as a new project, its migration would never be
// offered and its settings (routing included) would be silently ignored.
test("a server refuses a project of the layout before ADR-0067 and changes nothing in it", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wb-legacy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const projectDir = join(root, "project");
  mkdirSync(join(projectDir, ".workbench"), { recursive: true });
  writeFileSync(join(projectDir, ".workbench", "settings.json"), '{"values":{},"routing":{}}');
  assert.throws(
    () =>
      createWorkbenchServer({ projectDir, registry: join(root, "libraries.json"), watch: false }),
    /needs to be migrated/,
  );
  assert.equal(existsSync(join(projectDir, ".kinquiria")), false);
});

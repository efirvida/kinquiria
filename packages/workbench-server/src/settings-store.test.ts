import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

test("the settings are kept in a home reached through a link, and no link in the application's own folder is followed", () => {
  const top = mkdtempSync(join(tmpdir(), "settings-store-"));
  mkdirSync(join(top, "real", ".config"), { recursive: true });
  symlinkSync(join(top, "real"), join(top, "home"));
  const file = join(top, "home", ".config", "kinquiria", "deep", "settings.json");
  writeConfiguration(file, { a: 1 });
  assert.deepEqual(readConfiguration(file), { a: 1 });

  mkdirSync(join(top, "project"));
  mkdirSync(join(top, "elsewhere", "deep"), { recursive: true });
  symlinkSync(join(top, "elsewhere"), join(top, "project", ".kinquiria"));
  for (const path of ["settings.json", join("deep", "settings.json")])
    assert.throws(
      () => writeConfiguration(join(top, "project", ".kinquiria", path), {}),
      /must not contain symbolic links/,
    );
});

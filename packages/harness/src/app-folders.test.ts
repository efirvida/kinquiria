import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { appConfigHome, appDataHome } from "./app-folders.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "app-folders-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("the two folders of the app", () => {
  it("configuration is where each operating system keeps an application's files", () => {
    assert.equal(appConfigHome({}, home, "linux"), join(home, ".config", "kinquiria"));
    assert.equal(
      appConfigHome({ XDG_CONFIG_HOME: join(home, "xdg") }, home, "linux"),
      join(home, "xdg", "kinquiria"),
    );
    assert.equal(
      appConfigHome({ XDG_CONFIG_HOME: "relative" }, home, "linux"),
      join(home, ".config", "kinquiria"),
    );
    assert.equal(
      appConfigHome({}, home, "darwin"),
      join(home, "Library", "Application Support", "kinquiria"),
    );
    assert.equal(
      appConfigHome({ APPDATA: join(home, "Roaming") }, home, "win32"),
      join(home, "Roaming", "kinquiria"),
    );
  });

  it("data is ~/.kinquiria, beside nothing that a configuration reset would take", () => {
    assert.equal(appDataHome({}, home), join(home, ".kinquiria"));
    assert.notEqual(appDataHome({}, home), appConfigHome({}, home, "linux"));
  });

  it("explicit folders win: one for each, or one for both", () => {
    assert.equal(appConfigHome({ KINQUIRIA_CONFIG_HOME: "/c", KINQUIRIA_HOME: "/h" }, home), "/c");
    assert.equal(appDataHome({ KINQUIRIA_DATA_HOME: "/d", KINQUIRIA_HOME: "/h" }, home), "/d");
    assert.equal(appConfigHome({ KINQUIRIA_HOME: "/h" }, home), "/h");
    assert.equal(appDataHome({ KINQUIRIA_HOME: "/h" }, home), "/h");
    assert.equal(appDataHome({ KINQUIRIA_HOME: "" }, home), join(home, ".kinquiria"));
  });
});

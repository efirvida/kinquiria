import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { appHome } from "./retrieval-service.js";

let home: string;
let previousHome: string | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "app-home-"));
  previousHome = process.env.HOME;
  process.env.HOME = home;
});
afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  rmSync(home, { recursive: true, force: true });
});

describe("the app home", () => {
  it("is KINQUIRIA_HOME when it is set, whatever exists", () => {
    mkdirSync(join(home, ".gentle-science"));
    assert.equal(appHome({ KINQUIRIA_HOME: "/data/app" }), "/data/app");
  });

  it("is ~/.kinquiria when nothing exists yet", () => {
    assert.equal(appHome({}), join(home, ".kinquiria"));
  });

  it("keeps a home left under the name used before the product was named", () => {
    mkdirSync(join(home, ".gentle-science"));
    assert.equal(appHome({}), join(home, ".gentle-science"));
  });

  it("prefers ~/.kinquiria once it exists", () => {
    mkdirSync(join(home, ".gentle-science"));
    mkdirSync(join(home, ".kinquiria"));
    assert.equal(appHome({}), join(home, ".kinquiria"));
  });

  it("treats an empty KINQUIRIA_HOME as unset", () => {
    assert.equal(appHome({ KINQUIRIA_HOME: "" }), join(home, ".kinquiria"));
  });
});

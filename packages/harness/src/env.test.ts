import assert from "node:assert/strict";
import { test } from "node:test";
import { tokenCap } from "./delegation/service.js";
import { envSetting } from "./env.js";

test("a setting is read by its name, and by the name it had before the rename when only that is set", () => {
  assert.equal(envSetting("UI_STATE", {}), undefined);
  assert.equal(envSetting("UI_STATE", { KINQUIRIA_UI_STATE: "new" }), "new");
  assert.equal(envSetting("UI_STATE", { GS_UI_STATE: "old" }), "old");
  assert.equal(envSetting("UI_STATE", { KINQUIRIA_UI_STATE: "new", GS_UI_STATE: "old" }), "new");
});

test("the readers of the environment take either name", () => {
  const saved = [process.env.KINQUIRIA_CHILD_TOKEN_CAP, process.env.GS_CHILD_TOKEN_CAP];
  try {
    delete process.env.KINQUIRIA_CHILD_TOKEN_CAP;
    process.env.GS_CHILD_TOKEN_CAP = "84";
    assert.equal(tokenCap(), 84);
    process.env.KINQUIRIA_CHILD_TOKEN_CAP = "21";
    assert.equal(tokenCap(), 21);
  } finally {
    for (const [i, name] of ["KINQUIRIA_CHILD_TOKEN_CAP", "GS_CHILD_TOKEN_CAP"].entries()) {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    }
  }
});

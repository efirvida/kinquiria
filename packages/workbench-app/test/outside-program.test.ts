import assert from "node:assert/strict";
import { test } from "node:test";
import { outsideCommand, outsideFolder } from "../src/main/outside-program.ts";

test("only the word mcp in its place starts the application for another program", () => {
  assert.equal(outsideFolder(["kinquiria", "mcp", "/work"], true), "/work");
  assert.equal(outsideFolder(["electron", ".", "mcp", "/work"], false), "/work");
  assert.equal(outsideFolder(["kinquiria", "--no-sandbox", "mcp", "/work"], true), "/work");
  assert.equal(outsideFolder(["kinquiria", "mcp"], true), "");
  assert.equal(outsideFolder(["kinquiria", "--project", "mcp"], true), undefined);
  assert.equal(outsideFolder(["kinquiria"], true), undefined);
});

test("what is told to another program lasts: the file of the AppImage and not where it is mounted", () => {
  assert.deepEqual(
    outsideCommand("/work", {
      packaged: true,
      appPath: "/tmp/.mount",
      env: { APPIMAGE: "/opt/K.AppImage" },
    }),
    ["/opt/K.AppImage", "mcp", "/work"],
  );
  assert.deepEqual(outsideCommand("/work", { packaged: false, appPath: "/src", env: {} }), [
    process.execPath,
    "/src",
    "mcp",
    "/work",
  ]);
});

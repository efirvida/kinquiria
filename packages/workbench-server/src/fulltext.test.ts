import assert from "node:assert/strict";
import { test } from "node:test";
import { errorOf, withHarness } from "./test-support.js";

test("library.fullText offline says so, sends nothing and attaches nothing", () =>
  withHarness(async ({ call }) => {
    const before = (await call("library.libraries", {})).path.find((x) => x.id === "thesis");
    const result = await call("library.fullText", { libraryId: "thesis", sourceId: "S-0002" });
    assert.equal(result.status, "offline");
    assert.ok(result.attempts.length > 0);
    assert.ok(result.attempts.every((attempt) => attempt.outcome !== "stored"));
    const after = (await call("library.libraries", {})).path.find((x) => x.id === "thesis");
    assert.equal(after?.sourceCount, before?.sourceCount);
  }));

test("library.fullText refuses a read-only library, an unknown library and bad params", () =>
  withHarness(async ({ raw }) => {
    assert.equal(
      errorOf(await raw("library.fullText", { libraryId: "lab-shared", sourceId: "S-0001" })).code,
      "read_only_library",
    );
    assert.equal(
      errorOf(await raw("library.fullText", { libraryId: "nope", sourceId: "S-0001" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.fullText", { libraryId: "thesis" })).code,
      "invalid_params",
    );
  }));

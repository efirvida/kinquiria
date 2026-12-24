import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createNotebook } from "../src/renderer/views/notebook/create.ts";

describe("createNotebook", () => {
  it("refreshes the list, then opens the new notebook", async () => {
    const calls: string[] = [];
    const failure = await createNotebook({
      create: async () => {
        calls.push("create");
        return { path: "Untitled.ipynb" };
      },
      reload: () => calls.push("reload"),
      open: (path) => calls.push(`open ${path}`),
    });
    assert.equal(failure, undefined);
    assert.deepEqual(calls, ["create", "reload", "open Untitled.ipynb"]);
  });

  it("answers the refusal's words and opens nothing when the server refuses", async () => {
    const calls: string[] = [];
    const failure = await createNotebook({
      create: async () => {
        throw new Error("the notebook could not be created");
      },
      reload: () => calls.push("reload"),
      open: (path) => calls.push(`open ${path}`),
    });
    assert.equal(failure, "the notebook could not be created");
    assert.deepEqual(calls, []);
  });
});

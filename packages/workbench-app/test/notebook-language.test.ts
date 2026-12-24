import assert from "node:assert/strict";
import { test } from "node:test";
import { notebookLanguage, runtime, runtimeOf } from "../src/renderer/views/notebook/language.ts";
import type { Notebook } from "../src/renderer/views/notebook/types.ts";

test("a notebook says its language, in one of the ways files do", () => {
  const of = (metadata: object) => notebookLanguage({ metadata } as unknown as Notebook);
  assert.equal(of({ kernelspec: { name: "ir", language: "R" } }), "r");
  assert.equal(
    of({ kernelspec: { name: "julia-1.11" }, language_info: { name: "julia" } }),
    "julia",
  );
  assert.equal(of({ kernelspec: { name: "ir" } }), "r");
  assert.equal(of({}), "python");
  assert.equal(notebookLanguage(undefined), "python");
});

test("an environment is said by the language of its kernel and its version", () => {
  const said = (environment: Parameters<typeof runtimeOf>[0]) => {
    const { language, version } = runtimeOf(environment);
    return runtime(language, version);
  };
  assert.equal(said({ kernels: [], pythonVersion: "3.12.4" }), "Python 3.12.4");
  assert.equal(
    said({ kernels: [{ language: "r", version: "4.4.2" }], pythonVersion: "3.12.4" }),
    "R 4.4.2",
  );
  assert.equal(said({ kernels: [{ language: "bash" }] }), "Bash");
});

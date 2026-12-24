import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { chooseKernel, readKernels, wantedKernel } from "./kernelspecs.js";

const prefix = mkdtempSync(join(tmpdir(), "kernelspecs-"));
after(() => rmSync(prefix, { recursive: true, force: true }));

const spec = (name: string, text: string) => {
  const folder = join(prefix, "share", "jupyter", "kernels", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "kernel.json"), text);
};

test("the kernels of an environment are the ones its folder declares, Python's first, with their versions", () => {
  assert.deepEqual(readKernels(prefix), []);
  spec("ir", JSON.stringify({ argv: ["R"], display_name: "R", language: "R" }));
  spec("julia-1.11", JSON.stringify({ display_name: "Julia 1.11.2", language: "julia" }));
  spec("python3", JSON.stringify({ display_name: "Python 3 (ipykernel)", language: "python" }));
  spec("broken", "{");
  spec("mute", JSON.stringify({ display_name: "No language" }));
  mkdirSync(join(prefix, "conda-meta"));
  for (const file of ["r-base-4.4.2-h1_0.json", "r-basem-9-0.json", "python-3.12.4-h1_0.json"])
    writeFileSync(join(prefix, "conda-meta", file), "{}");
  assert.deepEqual(readKernels(prefix), [
    { name: "python3", language: "python", label: "Python 3 (ipykernel)", version: "3.12.4" },
    { name: "ir", language: "r", label: "R", version: "4.4.2" },
    { name: "julia-1.11", language: "julia", label: "Julia 1.11.2" },
  ]);
});

test("a notebook runs in the kernel it names, else in the first of its language, else in none", () => {
  const kernels = [
    { name: "python3", language: "python", label: "Python 3" },
    { name: "julia-1.10", language: "julia", label: "Julia 1.10" },
    { name: "julia-1.11", language: "julia", label: "Julia 1.11" },
  ];
  const of = (metadata: Record<string, unknown>) =>
    chooseKernel(kernels, wantedKernel(metadata))?.name;
  assert.equal(of({ kernelspec: { name: "julia-1.11", language: "julia" } }), "julia-1.11");
  assert.equal(of({ kernelspec: { name: "julia-1.9", language: "julia" } }), "julia-1.10");
  assert.equal(of({ kernelspec: { name: "myenv", language: "python" } }), "python3");
  assert.equal(of({}), "python3");
  assert.equal(of({ kernelspec: { name: "ir", language: "R" } }), undefined);
  // A file that names its kernel and not its language, or only the language.
  assert.deepEqual(wantedKernel({ kernelspec: { name: "ir" } }), { language: "r", name: "ir" });
  assert.deepEqual(wantedKernel({ language_info: { name: "R" } }), { language: "r" });
});

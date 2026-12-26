import assert from "node:assert/strict";
import { test } from "node:test";
import {
  languageOf,
  parseNotebook,
  serializeNotebook,
  sourceText,
  validateNotebook,
  validateOutput,
} from "./ipynb.js";

const code = (extra: object = {}) => ({
  cell_type: "code",
  id: "c1",
  metadata: {},
  source: "1 + 1",
  outputs: [],
  execution_count: null,
  ...extra,
});
const notebook = (...cells: object[]) => ({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: "python3", language: "python", display_name: "Python 3" } },
  cells,
});

test("a notebook with a cell of each kind is valid", () => {
  const value = notebook(
    { cell_type: "markdown", id: "m1", metadata: {}, source: ["# Title\n", "text"] },
    code(),
    { cell_type: "raw", id: "r1", metadata: {}, source: "raw" },
  );
  assert.deepEqual(validateNotebook(value), []);
});

test("each output kind is valid with its own fields", () => {
  const outputs = [
    { output_type: "stream", name: "stdout", text: "hello\n" },
    { output_type: "stream", name: "stderr", text: ["a\n", "b\n"] },
    {
      output_type: "execute_result",
      execution_count: 2,
      data: { "text/plain": "x  y\n1  2" },
      metadata: {},
    },
    { output_type: "display_data", data: { "image/png": "iVBOR" }, metadata: {} },
    {
      output_type: "error",
      ename: "KeyError",
      evalue: "'x'",
      traceback: ["Traceback", "KeyError"],
    },
  ];
  assert.deepEqual(validateNotebook(notebook(code({ outputs, execution_count: 2 }))), []);
  for (const output of outputs) assert.deepEqual(validateOutput(output), []);
});

test("the file-level problems are named", () => {
  assert.deepEqual(validateNotebook([]), ["notebook: expected an object"]);
  assert.match(validateNotebook({ ...notebook(), nbformat: 3 })[0] ?? "", /nbformat: expected 4/);
  const { metadata: _metadata, ...noMetadata } = notebook();
  assert.deepEqual(validateNotebook(noMetadata), ["metadata: required"]);
  const { cells: _cells, ...noCells } = notebook();
  assert.deepEqual(validateNotebook(noCells), ["cells: required"]);
  assert.deepEqual(validateNotebook({ ...notebook(), cells: {} }), ["cells: expected an array"]);
  assert.deepEqual(validateNotebook({ ...notebook(), metadata: [] }), [
    "metadata: expected an object",
  ]);
});

test("the cell problems are named, in file order", () => {
  assert.match(
    validateNotebook({ ...notebook(), cells: [1] })[0] ?? "",
    /cells\[0\]: expected an object/,
  );
  assert.match(
    validateNotebook(notebook({ cell_type: "chart", source: "" }))[0] ?? "",
    /cells\[0\]\.cell_type: expected one of code, markdown, raw/,
  );
  assert.match(
    validateNotebook(notebook({ cell_type: "markdown" }))[0] ?? "",
    /cells\[0\]\.source: required/,
  );
  assert.match(
    validateNotebook(notebook({ cell_type: "markdown", source: [1] }))[0] ?? "",
    /cells\[0\]\.source/,
  );
  assert.match(
    validateNotebook(notebook({ cell_type: "markdown", source: 3 }))[0] ?? "",
    /cells\[0\]\.source: expected a string or an array of strings/,
  );
  const { outputs: _outputs, ...noOutputs } = code();
  assert.match(validateNotebook(notebook(noOutputs))[0] ?? "", /cells\[0\]\.outputs: required/);
  const { execution_count: _count, ...noCount } = code();
  assert.match(
    validateNotebook(notebook(noCount))[0] ?? "",
    /cells\[0\]\.execution_count: required/,
  );
  assert.match(
    validateNotebook(notebook(code({ execution_count: 1.5 })))[0] ?? "",
    /cells\[0\]\.execution_count: expected an integer or null/,
  );
  assert.match(
    validateNotebook(notebook(code({ outputs: {} })))[0] ?? "",
    /cells\[0\]\.outputs: expected an array/,
  );
  assert.match(
    validateNotebook(notebook(code(), code()))[0] ?? "",
    /cells\[1\]\.id: duplicate id c1/,
  );
  assert.match(
    validateNotebook(notebook(code({ id: "" })))[0] ?? "",
    /cells\[0\]\.id: expected a non-empty string/,
  );
});

test("the output problems are named", () => {
  const bad = (output: object) => validateNotebook(notebook(code({ outputs: [output] })))[0] ?? "";
  assert.match(
    bad({ output_type: "html" }),
    /cells\[0\]\.outputs\[0\]\.output_type: expected one of stream, execute_result, display_data, error/,
  );
  assert.match(bad({ output_type: "stream", name: "stdin", text: "" }), /\.name: expected one of/);
  assert.match(bad({ output_type: "stream", name: "stdout" }), /\.text: required/);
  assert.match(bad({ output_type: "execute_result", metadata: {}, data: {} }), /execution_count/);
  assert.match(
    bad({ output_type: "execute_result", execution_count: 1, metadata: {} }),
    /\.data: required/,
  );
  assert.match(
    bad({ output_type: "display_data", data: [], metadata: {} }),
    /\.data: expected an object/,
  );
  assert.match(bad({ output_type: "display_data", data: {} }), /\.metadata: required/);
  assert.match(bad({ output_type: "error", ename: "E", evalue: "v" }), /\.traceback: required/);
  assert.match(
    bad({ output_type: "error", ename: "E", evalue: "v", traceback: [1] }),
    /\.traceback: expected an array of strings/,
  );
  assert.match(validateOutput(7)[0] ?? "", /output: expected an object/);
});

test("unknown keys are accepted at every level and survive a round trip", () => {
  const value = {
    ...notebook(
      code({
        "x-cell": [1],
        outputs: [
          { output_type: "stream", name: "stdout", text: "a", "x-out": true },
          { output_type: "error", ename: "E", evalue: "v", traceback: [], extra: { a: 1 } },
        ],
      }),
    ),
    "x-top": { keep: "me" },
  };
  assert.deepEqual(validateNotebook(value), []);
  const back = JSON.parse(serializeNotebook(value as never));
  assert.deepEqual(back, value);
  assert.deepEqual(parseNotebook(serializeNotebook(value as never)), value);
});

test("serializing writes one-space indent and a trailing newline, like Jupyter", () => {
  const text = serializeNotebook(notebook() as never);
  assert.ok(text.endsWith("}\n"));
  assert.match(text, /\n "nbformat": 4,/);
});

test("parse refuses text that is not JSON or not a notebook, with the first problem", () => {
  assert.throws(() => parseNotebook("{ nope"), /not valid JSON/);
  assert.throws(() => parseNotebook('{"nbformat":4,"metadata":{}}'), /cells: required/);
});

test("sourceText joins an array source and languageOf reads the kernelspec or language_info", () => {
  assert.equal(sourceText({ source: ["a\n", "b"] }), "a\nb");
  assert.equal(sourceText({ source: "c" }), "c");
  assert.equal(languageOf(notebook() as never), "python");
  assert.equal(
    languageOf({ ...notebook(), metadata: { language_info: { name: "julia" } } } as never),
    "julia",
  );
  assert.equal(languageOf({ ...notebook(), metadata: {} } as never), undefined);
});

test("a small number is written as Python writes it, so saving changes no line that was not edited", () => {
  const text = serializeNotebook(
    notebook(
      code({
        metadata: { tool: [1e-7, -2.5e-9, 1e-12, 0.001, 2, "1e-7"] },
      }),
    ),
  );
  for (const number of ["1e-07", "-2.5e-09", "1e-12", "0.001", '"1e-7"'])
    assert.match(text, new RegExp(`^ +${number.replace(".", "\\.")},?$`, "m"));
  assert.deepEqual(
    (JSON.parse(text) as { cells: { metadata: { tool: unknown[] } }[] }).cells[0]?.metadata.tool,
    [1e-7, -2.5e-9, 1e-12, 0.001, 2, "1e-7"],
  );
});

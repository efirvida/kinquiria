import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { askForData } from "@kinquiria/core";
import { createDocumentService } from "./documents.js";
import { InvalidParams } from "./errors.js";
import type { PictureAsk } from "./picture-ask.js";
import { createPrinted, evenTable, plainLatex } from "./printed.js";
import { validateResult } from "./protocol.js";

const table = {
  version: 1,
  source: { name: "Table 2", work: "Wang and Li 2022", page: 3 },
  headRows: 1,
  printed: [
    ["Adhesive", "Mean life"],
    ["Baseline", "167 700"],
  ],
  changed: [{ row: 1, column: 1, value: "167 900" }],
};
const saying = (answer: string): Pick<PictureAsk, "ask"> => ({
  ask: async (_picture, question) => ({
    said: await askForData(question, "", async () => answer),
    by: "see",
  }),
});

async function inProject(
  run: (dir: string, docs: ReturnType<typeof createDocumentService>) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-printed-"));
  try {
    await run(dir, createDocumentService({ projectDir: dir, changed: () => undefined }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("a table is kept as a CSV with what is printed beside it, and never over another one", async () => {
  await inProject(async (dir, docs) => {
    const printed = createPrinted(docs, saying(""));
    const first = await printed.create({ table, name: "Wang and Li 2022 Table 2" });
    assert.deepEqual(first, {
      path: "data/tables/wang-and-li-2022-table-2.csv",
      printed: "data/tables/wang-and-li-2022-table-2.table.json",
    });
    assert.equal(
      await readFile(join(dir, first.path), "utf8"),
      "Adhesive,Mean life\nBaseline,167900\n",
    );
    assert.deepEqual(JSON.parse(await readFile(join(dir, first.printed), "utf8")), table);
    await mkdir(join(dir, "data/tables"), { recursive: true });
    await writeFile(join(dir, "data/tables/wang-and-li-2022-table-2-2.csv"), "mine\n");
    const second = await printed.create({ table, name: "Wang and Li 2022 Table 2" });
    assert.equal(second.path, "data/tables/wang-and-li-2022-table-2-3.csv");
    await assert.rejects(
      printed.create({ table: { ...table, printed: [] }, name: "x" }),
      InvalidParams,
    );
    assert.equal((await readdir(join(dir, "data/tables"))).length, 5);
  });
});

test("what a model answers is taken only when it is what was asked", async () => {
  assert.equal(plainLatex("$$\\rho = \\frac{a}{b}$$"), "\\rho = \\frac{a}{b}");
  assert.equal(plainLatex(" "), undefined);
  assert.deepEqual(
    evenTable({
      headRows: 1,
      rows: [
        ["a", "b"],
        ["1", "2", "3"],
      ],
    }),
    {
      headRows: 1,
      rows: [
        ["a", "b", ""],
        ["1", "2", "3"],
      ],
    },
  );
  assert.equal(evenTable({ headRows: 0, rows: [["one"]] }), undefined);
  await inProject(async (_dir, docs) => {
    const equation = await createPrinted(docs, saying('{"latex": "E=mc^2"}')).transcribe({
      picture: "-",
      as: "equation",
    });
    assert.deepEqual(equation, { latex: "E=mc^2", by: "see" });
    assert.deepEqual(validateResult("reader.transcribe", equation), []);
    for (const answer of ['{"latex": ""}', "I cannot read it.", '{"latex": "x", "sure": true}'])
      await assert.rejects(
        createPrinted(docs, saying(answer)).transcribe({ picture: "-", as: "equation" }),
      );
  });
});

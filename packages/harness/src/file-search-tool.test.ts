import assert from "node:assert/strict";
import { test } from "node:test";
import { type FileSearch, fileSearchTools } from "./file-search-tool.js";

test("a text is found by file and line, and that there is more is said", async () => {
  const asked: FileSearch[] = [];
  let truncated = false;
  const [tool] = fileSearchTools(async (search) => {
    asked.push(search);
    return {
      files: [{ path: "refs.bib", hits: [{ line: 3, text: "  @article{smith2019," }] }],
      truncated,
    };
  });
  const run = async (params: Record<string, unknown>) =>
    JSON.parse(String((await tool?.execute(params, undefined as never))?.content[0]?.text));
  assert.deepEqual(await run({ query: "smith2019", only: "*.bib" }), {
    files: [{ path: "refs.bib", lines: ["3: @article{smith2019,"] }],
  });
  truncated = true;
  assert.match((await run({ query: "th" })).more, /longer text/);
  assert.deepEqual(asked, [
    { query: "smith2019", wholeWord: false, limit: 60, only: "*.bib" },
    { query: "th", wholeWord: false, limit: 60 },
  ]);
});

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { slashed } from "@kinquiria/core/slashes";
import * as harness from "../dist/index.js";

/** What passes between the agents and the application has one format (ADR-0091): this walks all of it. */
const here = dirname(fileURLToPath(import.meta.url));
const packages = join(here, "../..");

/** Where an object may hold fields that the schema does not name, and what checks them instead. */
const OPEN = {
  "capability_call $.arguments": "the schema of the tool that is called",
  "connectors_call $.arguments": "the program that is called, with the schema that it gives in connectors_read",
  "evidence_verify_locator $.locator.selectors[]": "validateLocator",
  "ledger_record_checks $.checks[]": "validateCheck",
  "library_sources $.where": "the filter reader, which names the field or the operator it does not know",
};
const parts = (schema, path = "$") => [
  [path, schema],
  ...Object.entries(schema.properties ?? {}).flatMap(([name, one]) => parts(one, `${path}.${name}`)),
  ...(schema.items ? parts(schema.items, `${path}[]`) : []),
  ...["anyOf", "oneOf"].flatMap((some) => (schema[some] ?? []).flatMap((one) => parts(one, path))),
];
async function allTools() {
  const tools = new Map();
  const pi = { registerTool: (tool) => tools.set(tool.name, tool), on() {}, getAllTools: () => [], registerCommand() {} };
  for (const file of readdirSync(here).filter((name) => name.endsWith(".js"))) {
    const { default: extension } = await import(pathToFileURL(join(here, file)).href);
    if (typeof extension === "function") extension(pi);
  }
  // The tools of a workplace speak to a port that the application gives.
  const port = {};
  harness.notebookExtension(port, {}, port)(pi);
  harness.manuscriptExtension(port)(pi);
  harness.suggestionExtension(port)(pi);
  harness.readingExtension([...harness.claimTools(port), ...harness.keptTools(port), ...harness.connectorTools({ known: [] })])(pi);
  return [...tools.values()];
}

test("every tool declares all that it takes", async () => {
  const tools = await allTools();
  assert.ok(tools.length > 95, `${tools.length}`);
  const open = tools.flatMap(({ name, parameters }) => {
    assert.equal(parameters?.type, "object", name);
    return parts(parameters)
      .filter(([, one]) => (one.type === "object" || one.properties) && one.additionalProperties !== false)
      // A part that is one of several forms is closed in each of them.
      .filter(([, one]) => one.oneOf === undefined && one.anyOf === undefined)
      .map(([path]) => `${name} ${path}`);
  });
  assert.deepEqual(open.sort(), Object.keys(OPEN).sort());
});

const sources = ["core", "harness", "formats", "workbench-server", "driver"].flatMap((name) =>
  ["src", "extensions"].flatMap((folder) => {
    try {
      return readdirSync(join(packages, name, folder), { recursive: true })
        .filter((file) => /\.(ts|js)$/.test(file) && !/\.test\.|review-test-models/.test(file))
        .map((file) => join(packages, name, folder, file));
    } catch {
      return [];
    }
  }),
);
const having = (what) =>
  sources.filter((file) => what.test(readFileSync(file, "utf8"))).map((file) => slashed(relative(packages, file))).sort();

test("what a model writes is read as data in one place, and by who asks through it", () => {
  // Whoever has the text of an answer: each of them hands it to `askForData`, `readAnswer` or `reportIn`.
  assert.deepEqual(having(/\bnestedAnswerText\(/), [
    "harness/extensions/evidence.js",
    "harness/extensions/judge-model.js",
    "harness/src/delegation/nested.ts",
    "harness/src/nested-model-call.ts",
  ]);
  assert.deepEqual(having(/\.streamSimple\(/), [
    "harness/extensions/evidence.js",
    "harness/extensions/judge-model.js",
    "harness/src/delegation/nested.ts",
  ]);
  // An instruction does not describe a format of its own: the format is declared and sent with it.
  assert.deepEqual(having(/(strict JSON|Answer only with JSON|JSON only)/), []);
});

test("the result of a tool is made in one place", () => {
  assert.deepEqual(having(/text: JSON\.stringify\(/), ["harness/src/tool-result.ts"]);
});

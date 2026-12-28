import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ProofPort, type ProofVerdict, proofTools } from "./proof-tools.js";

const GOOD: ProofVerdict = {
  state: "checked",
  messages: [],
  theorems: [
    { name: "a", line: 2, state: "proved", states: "1 = 1", through: [], axioms: [] },
    { name: "b", line: 3, state: "rests", states: "2 = 2", through: ["c"], axioms: [] },
  ],
};
const rig = (options: { isolated?: boolean; verdict?: ProofVerdict } = {}) => {
  const checked: string[] = [];
  const port: ProofPort = {
    list: async () => ["f.lean"],
    read: async (path) => (path === "f.lean" ? "saved" : undefined),
    isolated: async () => options.isolated !== false,
    check: async (text) => {
      checked.push(text);
      return options.verdict ?? GOOD;
    },
  };
  const [reads, tool] = proofTools(port);
  assert.ok(reads !== undefined && tool !== undefined);
  const run = async (params: object, context?: object) => {
    const { content } = await tool.execute(params as never, context as never);
    return JSON.parse(content[0]?.text ?? "") as Record<string, unknown>;
  };
  const read = async (params: object) => {
    const { content } = await reads.execute(params as never, undefined);
    return JSON.parse(content[0]?.text ?? "") as Record<string, unknown>;
  };
  return { run, read, checked };
};

describe("the agent asks Lean", () => {
  it("about the saved file, or about a text it tries, and nobody is asked where it runs isolated", async () => {
    const { run, checked } = rig();
    assert.deepEqual(await run({ path: "f.lean" }), {
      status: "checked",
      theorems: [
        { name: "a", line: 2, state: "proved", states: "1 = 1" },
        { name: "b", line: 3, state: "rests", states: "2 = 2", through: ["c"] },
      ],
      messages: [],
    });
    await run({ path: "new.lean", text: "tried" });
    assert.deepEqual(checked, ["saved", "tried"]);
    assert.equal((await run({ path: "gone.lean" })).status, "not_found");
    assert.equal((await run({ path: "f.py" })).status, "invalid");
    assert.equal(checked.length, 2);
  });

  it("reads the Lean files of the project", async () => {
    const { read } = rig();
    assert.deepEqual(await read({}), { files: ["f.lean"] });
    assert.deepEqual(await read({ path: "f.lean" }), { path: "f.lean", text: "1: saved" });
    assert.equal((await read({ path: "gone.lean" })).status, "not_found");
  });

  it("asks the person, with the text, where nothing isolates it", async () => {
    const { run, checked } = rig({ isolated: false });
    const seen: unknown[] = [];
    const ui = (approved: boolean) => ({
      ui: {
        hasUI: true,
        confirm: async (title: string, message: string) => {
          seen.push([title, message]);
          return approved;
        },
      },
    });
    assert.equal((await run({ path: "f.lean", text: "tried" }, ui(false))).status, "declined");
    assert.deepEqual([seen, checked], [[["Let Lean read f.lean?", "tried"]], []]);
    assert.equal((await run({ path: "f.lean", text: "tried" }, ui(true))).status, "checked");
    await assert.rejects(run({ path: "f.lean", text: "tried" }), /needs a person/);
  });

  it("says the errors first, and that there are more", async () => {
    const message = (severity: "error" | "warning", line: number) => ({
      severity,
      line,
      column: 0,
      text: "x".repeat(3_000),
    });
    const { run } = rig({
      verdict: {
        state: "errors",
        theorems: [],
        messages: [
          ...Array.from({ length: 25 }, (_, at) => message("warning", at + 1)),
          message("error", 40),
        ],
      },
    });
    const said = (await run({ path: "f.lean" })) as {
      messages: { line: number; text: string }[];
      moreMessages: number;
    };
    assert.deepEqual(
      [said.messages.length, said.messages[0]?.line, said.moreMessages],
      [20, 40, 6],
    );
    assert.ok((said.messages[0]?.text.length ?? 0) < 1_600);
  });
});

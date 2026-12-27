import assert from "node:assert/strict";
import { test } from "node:test";
import { type ClaimCheck, claimTools } from "./claim-tools.js";
import type { NotebookConfirmUi } from "./notebook-gate.js";
import type { NotebookExtensionHost } from "./notebook-tools.js";
import { readingExtension } from "./reading-extension.js";

const CHECK: ClaimCheck = {
  id: "C-001",
  dimension: "methodological-assessment",
  outcome: "inconclusive",
  reason: "Two least-squares fits; the difference of their slopes was not tested.",
  limitations: ["Eutherian mammals only."],
};

/** The tool over one claim, and what it recorded and asked. */
function checking(status: string, answer: boolean) {
  const recorded: ClaimCheck[] = [];
  const asked: string[] = [];
  const tool = claimTools({
    list: async () => [],
    read: async () => ({ text: "Small and large mammals differ.", status }),
    check: async (check) => void recorded.push(check),
  }).find(({ name }) => name === "claim_check");
  const ui: NotebookConfirmUi = {
    hasUI: true,
    confirm: async (title, message) => {
      asked.push(`${title}\n${message}`);
      return answer;
    },
  };
  return { recorded, asked, run: () => tool?.execute({ ...CHECK }, { ui }) };
}

test("a check of a claim is recorded when the person lets it, and they read all of it before", async () => {
  const { recorded, asked, run } = checking("promoted", true);
  await run();
  assert.deepEqual(recorded, [CHECK]);
  for (const words of ["C-001", "Small and large", CHECK.reason, "Eutherian mammals only."])
    assert.ok(asked[0]?.includes(words), words);
});

test("nothing is recorded when the person says no, nor on a draft, which is not even asked about", async () => {
  const refused = checking("promoted", false);
  await refused.run();
  assert.deepEqual(refused.recorded, []);
  const draft = checking("draft", true);
  assert.match(JSON.stringify(await draft.run()), /a claim the person accepted/);
  assert.deepEqual([draft.recorded, draft.asked], [[], []]);
});

test("as the application registers it, the question reaches the person", async () => {
  const { recorded } = await (async () => {
    const recorded: ClaimCheck[] = [];
    const tools = claimTools({
      list: async () => [],
      read: async () => ({ status: "promoted" }),
      check: async (check) => void recorded.push(check),
    });
    const registered: Parameters<NotebookExtensionHost["registerTool"]>[0][] = [];
    readingExtension(tools)({ registerTool: (tool) => void registered.push(tool) });
    const tool = registered.find(({ name }) => name === "claim_check");
    assert.equal(tool?.annotations.readOnlyHint, false);
    assert.equal(registered[0]?.annotations.readOnlyHint, true);
    await tool?.execute("1", { ...CHECK }, undefined, undefined, {
      hasUI: true,
      ui: { confirm: async () => true },
    });
    return { recorded };
  })();
  assert.equal(recorded.length, 1);
});

test("where nothing can be recorded the tool is not there", () => {
  assert.deepEqual(
    claimTools({ list: async () => [], read: async () => ({}) }).map(({ name }) => name),
    ["ledger_claims"],
  );
});

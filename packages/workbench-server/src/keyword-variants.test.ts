import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PiDriver } from "@kinquiria/driver";
import { listConcepts, proposeVariantsInLibrary } from "@kinquiria/harness";
import { type AgentOptions, routeOf } from "./agent-setup.js";
import { buildVariantsPrompt } from "./keyword-variants.js";
import { PROPOSING_WORK } from "./proposing.js";

/** Dev and tests run this feature on Haiku 5.5 only (the owner's rule); the product takes the model from routing. */
const HAIKU = "claude-haiku-5-5";

import { errorOf, type Harness, importBibliography, withHarness } from "./test-support.js";

async function seed({ call, fixture }: Harness): Promise<void> {
  const entries: [string, string][] = [
    ["FEM", "a1"],
    ["FEM, wind turbine", "a2"],
    ["finite element method", "a3"],
    ["Finite element method, FEM", "a4"],
    ["rainflow counting", "a5"],
  ];
  const bibtex = entries
    .map(
      ([keywords, key], i) =>
        `@article{${key},\n  title={Seed ${i + 1}},\n  author={Researcher, Example},\n  year={202${i}},\n  doi={10.5555/variants.${i + 1}},\n  keywords={${keywords}}\n}`,
    )
    .join("\n\n");
  writeFileSync(join(fixture.projectDir, "variants.bib"), bibtex);
  await importBibliography(call, "variants.bib", "thesis");
}

/**
 * A model that never runs: when told to work it does what the agent would, calling the tool's
 * function with the roots found in the instruction, and records which model it was pinned to.
 */
function fakeAgent(seen: { pins: unknown[]; prompts: string[] }): AgentOptions {
  return {
    createDriver: (_onDialog, _session, work, _grounded, _choice, _facts, tools) => {
      seen.pins.push(work);
      const driver: PiDriver = {
        subscribe: () => () => undefined,
        steer: async () => undefined,
        abort: async () => undefined,
        dispose: async () => undefined,
        async prompt(text) {
          seen.prompts.push(text);
          // The tool it is told to call is there from the first word: some providers never show one that is asked for later.
          assert.ok(
            tools?.some((name) => text.includes(`call ${name}`) || text.includes(`Call ${name}`)),
          );
          assert.doesNotMatch(text, /capability_describe/);
          const root = /^- thesis: (.+)$/m.exec(text)?.[1];
          assert.ok(root, "the instruction names the library root");
          const workspace = /workspace: (.+)$/m.exec(text)?.[1] ?? "";
          await proposeVariantsInLibrary(
            {
              workspace,
              libraryRoot: root,
              labels: ["FEM", "finite element method"],
              evidence: "Both are used for the same numerical method in S-0003.",
              packet: "with abstract",
            },
            { model: HAIKU },
          );
        },
      };
      return driver;
    },
  };
}

test("with no model connected the ask is refused with the typed, honest error and starts nothing", () =>
  withHarness(async ({ raw, call }) => {
    const error = errorOf(await raw("keywords.variants.ask", { normalForm: "fem" }));
    assert.equal(error.code, "agent_unavailable");
    assert.match(error.message, /No agent is connected/);
    assert.deepEqual((await call("vocabulary.proposals.list", {})).proposals, []);
  }));

test("asking starts a background task routed as extraction; the proposals it records are agent proposals and nothing is bound", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const { taskId } = await h.call("keywords.variants.ask", { normalForm: "fem" });
      assert.ok(taskId);
      for (
        let i = 0;
        i < 200 && !h.events.some((e) => e.event === "vocabulary.proposals.changed");
        i++
      )
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.deepEqual(seen.pins, ["reading"]);
      assert.equal(PROPOSING_WORK, "reading");
      const { proposals } = await h.call("vocabulary.proposals.list", { state: "pending" });
      assert.equal(proposals.length, 1);
      const [proposal] = proposals;
      assert.equal(proposal?.origin, "agent");
      assert.equal(proposal?.model, HAIKU);
      assert.equal(proposal?.packet, "with abstract");
      assert.deepEqual(proposal?.forms, ["fem", "finite element method"]);
      assert.deepEqual((await h.call("vocabulary.concepts.list", {})).concepts, []);
      assert.deepEqual(listConcepts(h.fixture.thesisRoot), []);
      // The task is an agent session, visible by its id, showing the question and not our instruction.
      const { sessions } = await h.call("agent.sessions", {});
      assert.equal(sessions.find((s) => s.id === taskId)?.kind, "research");
      const { items } = await h.call("agent.transcript", { sessionId: taskId });
      assert.deepEqual(items[0], {
        kind: "user_text",
        id: "u1",
        text: "Ask for variants of “FEM”",
        // When the person asked, from the harness clock.
        ts: "2026-10-25T12:00:00.000Z",
      });
      // It only proposes, and no internal agent is named in what the person reads.
      assert.match(seen.prompts[0] ?? "", /only proposes/);
      assert.match(seen.prompts[0] ?? "", /keywords_propose_variants/);
    },
    { agent: fakeAgent(seen) },
  );
});

test("a keyword no source prints is not_found, and the scope can be one library", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      assert.equal(
        errorOf(await h.raw("keywords.variants.ask", { normalForm: "no such thing" })).code,
        "not_found",
      );
      assert.equal(
        errorOf(
          await h.raw("keywords.variants.ask", { normalForm: "fem", libraryId: "lab-shared" }),
        ).code,
        "read_only_library",
      );
      assert.equal(
        errorOf(
          await h.raw("keywords.variants.ask", {
            normalForm: "no such thing",
            libraryId: "thesis",
          }),
        ).code,
        "not_found",
      );
      assert.equal(
        errorOf(await h.raw("keywords.variants.ask", { normalForm: " - " })).code,
        "invalid_params",
      );
      assert.deepEqual(seen.pins, []);
    },
    { agent: fakeAgent(seen) },
  );
});

test("the instruction is bounded: it names the keyword, the libraries and the sources, and says nothing is bound", () => {
  const text = buildVariantsPrompt("/p", {
    normalForm: "fem",
    labels: ["FEM"],
    sampleRefs: ["thesis:S-0001"],
    sourceCount: 3,
    libraries: [{ id: "thesis", root: "/p/lib" }],
    boundTo: { label: "Finite element method", forms: ["fem", "finite element method"] },
  });
  for (const part of [
    "“FEM”",
    "- thesis: /p/lib",
    "thesis:S-0001",
    "Finite element method",
    "Nothing is bound",
  ])
    assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /gentle-pi|posture|\b(scout|worker|verifier|critic|judge|writer)\b/i);
});

test("a task follows its kind of work's route, and the conversation's when that has no model", () => {
  const rows = [
    { kind: "conversation", model: { value: "sonnet" } },
    { kind: "reading", model: { value: HAIKU } },
    { kind: "writing", model: { value: null } },
  ];
  assert.equal(routeOf(rows, "reading")?.model.value, HAIKU);
  assert.equal(routeOf(rows, "writing")?.model.value, "sonnet");
  assert.equal(routeOf(rows)?.model.value, "sonnet");
});

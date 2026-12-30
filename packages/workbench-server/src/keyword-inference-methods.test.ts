import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PiDriver } from "@kinquiria/driver";
import {
  groupKeywordsInLibrary,
  inferKeywordsInLibrary,
  listConcepts,
  listInferredProposals,
  listKeywordAssertions,
  proposeInferredKeywords,
  readInferenceSources,
} from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";
import { buildGroupingsPrompt, buildInferencePrompt } from "./keyword-inference.js";
import { PROPOSING_WORK } from "./proposing.js";
import { errorOf, type Harness, importBibliography, withHarness } from "./test-support.js";

const HAIKU = "claude-haiku-5-5";

async function seed({ call, fixture }: Harness): Promise<void> {
  const bibtex = [
    `@article{a1,\n  title={Debonding of scarf joints},\n  author={Researcher, Example},\n  year={2021},\n  doi={10.5555/inf.1},\n  abstract={We report the crack growth rate of bonded joints.},\n  journal={Composite Structures}\n}`,
    `@article{a2,\n  title={Wind blade study},\n  author={Researcher, Example},\n  year={2022},\n  doi={10.5555/inf.2},\n  keywords={FEM}\n}`,
    `@article{a3,\n  title={Another study},\n  author={Researcher, Example},\n  year={2023},\n  doi={10.5555/inf.3},\n  keywords={finite element method}\n}`,
  ].join("\n\n");
  writeFileSync(join(fixture.projectDir, "inf.bib"), bibtex);
  await importBibliography(call, "inf.bib", "thesis");
}

/** A scripted model: it does what the agent would, calling the tool function with what the instruction names. */
function fakeAgent(
  seen: { pins: unknown[]; prompts: string[] },
  act: (p: string, root: string, workspace: string) => Promise<void>,
): AgentOptions {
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
          const root = /^- thesis: (.+)$/m.exec(text)?.[1] ?? "";
          const workspace = /workspace: (.+)$/m.exec(text)?.[1] ?? "";
          await act(text, root, workspace);
        },
      };
      return driver;
    },
  };
}
const debonding = async (h: Harness): Promise<string> => {
  const rows = (await h.call("library.sources", { includeKeywords: true, limit: 500 })).rows;
  const row = rows.find((r) => r.title === "Debonding of scarf joints");
  assert.ok(row);
  return row.qualifiedRef;
};
const changed = async (h: Harness) => {
  for (let i = 0; i < 200 && !h.events.some((e) => e.event === "vocabulary.proposals.changed"); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
};

test("with no model connected both asks are refused with the typed error and start nothing", () =>
  withHarness(async ({ raw }) => {
    for (const method of ["keywords.infer.ask", "keywords.groupings.ask"] as const) {
      const error = errorOf(await raw(method, {}));
      assert.equal(error.code, "agent_unavailable");
      assert.match(error.message, /No agent is connected/);
    }
  }));

test("inference: a scripted model's grounded keyword is a pending proposal routed as extraction; a person's accept counts it as inferred", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const ref = await debonding(h);
      const ask = await h.call("keywords.infer.ask", { refs: [ref] });
      assert.equal(ask.batch, 1);
      assert.equal(ask.remaining, 0);
      await changed(h);
      assert.deepEqual(seen.pins, [PROPOSING_WORK]);
      assert.match(seen.prompts[0] ?? "", /crack growth rate/);
      assert.match(seen.prompts[0] ?? "", /only proposes/);
      const { proposals } = await h.call("keywords.infer.list", {});
      assert.equal(proposals.length, 1);
      assert.equal(proposals[0]?.model, HAIKU);
      assert.equal(proposals[0]?.field, "abstract");
      assert.equal(proposals[0]?.state, "pending");
      assert.deepEqual(listKeywordAssertions(h.fixture.thesisRoot), []);
      const before = (await h.call("keywords.provenance", {})).keywords.find(
        (k) => k.normalForm === "crack growth",
      );
      assert.equal(before, undefined);
      await h.call("keywords.infer.decide", { normalForm: "crack growth", decision: "accept" });
      const row = (await h.call("keywords.provenance", {})).keywords.find(
        (k) => k.normalForm === "crack growth",
      );
      assert.equal(row?.inferred, 1);
      assert.equal(row?.extracted, 0);
      assert.equal(
        errorOf(
          await h.raw("keywords.infer.decide", { normalForm: "crack growth", decision: "accept" }),
        ).code,
        "not_found",
      );
      // Undo: the keyword is not written any more and its proposal waits again; it can be decided again.
      const undone = await h.call("keywords.infer.reopen", { normalForm: "crack growth" });
      assert.deepEqual(undone.reopened, [proposals[0]?.id]);
      assert.deepEqual(listKeywordAssertions(h.fixture.thesisRoot), []);
      const [again] = (await h.call("keywords.infer.list", { state: "pending" })).proposals;
      assert.equal(again?.id, proposals[0]?.id);
      assert.equal(again?.decidedBy, undefined);
      assert.equal(
        errorOf(await h.raw("keywords.infer.reopen", { normalForm: "crack growth" })).code,
        "not_found",
      );
      await h.call("keywords.infer.decide", { normalForm: "crack growth", decision: "accept" });
      const [written] = listKeywordAssertions(h.fixture.thesisRoot);
      assert.equal(written?.id, "KA-0002", "the id of a withdrawn keyword is not used again");
      await h.call("keywords.infer.reopen", { normalForm: "crack growth" });
      await h.call("keywords.infer.decide", { normalForm: "crack growth", decision: "reject" });
      await h.call("keywords.infer.reopen", { normalForm: "crack growth" });
      assert.equal((await h.call("keywords.infer.list", { state: "pending" })).proposals.length, 1);
    },
    {
      agent: fakeAgent(seen, async (text, root, workspace) => {
        const ref = /^- (thesis:\S+)$/m.exec(text)?.[1] ?? "";
        const items = [
          {
            ref,
            keywords: [{ label: "Crack growth", field: "abstract", quote: "crack growth rate" }],
          },
        ];
        const out = await inferKeywordsInLibrary(
          { workspace, libraryRoot: root, items },
          { model: HAIKU },
        );
        assert.equal(out.recorded.length, 1);
      }),
    },
  );
});

test("inference: only sources without declared keywords are sent, bounded; refs outside the library and too many refs are refused", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      assert.equal(
        errorOf(await h.raw("keywords.infer.ask", { refs: ["thesis:S-9999"] })).code,
        "not_found",
      );
      const many = Array.from({ length: 26 }, (_, i) => `thesis:S-${i}`);
      assert.equal(
        errorOf(await h.raw("keywords.infer.ask", { refs: many })).code,
        "invalid_params",
      );
      assert.equal(
        errorOf(await h.raw("keywords.infer.ask", { libraryId: "lab-shared" })).code,
        "read_only_library",
      );
      assert.deepEqual(seen.pins, []);
    },
    { agent: fakeAgent(seen, async () => undefined) },
  );
});

test("inference: all the references, and the next ones are those the agent has not read", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const refs = Array.from(
        { length: 24 },
        (_, n) =>
          `@article{m${n},\n  title={More ${n}},\n  author={Researcher, Example},\n  year={2020},\n  doi={10.5555/more.${n}}\n}`,
      );
      writeFileSync(join(h.fixture.projectDir, "more.bib"), refs.join("\n\n"));
      await importBibliography(h.call, "more.bib", "thesis");
      const total = (await h.call("library.sources", { libraryId: "thesis", limit: 500 })).total;
      const first = await h.call("keywords.infer.ask", { all: true });
      assert.deepEqual([first.batch, first.remaining], [25, total - 25]);
      for (let i = 0; i < 200 && seen.prompts.length === 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      const named = (text = "") =>
        [...text.matchAll(/^- (thesis:S-\S+)$/gm)].map(([, ref]) => ref ?? "");
      const read = named(seen.prompts[0]);
      assert.equal(read.length, 25);
      await proposeInferredKeywords(
        h.fixture.thesisRoot,
        { model: HAIKU, items: read.map((ref) => ({ ref, keywords: [] })) },
        readInferenceSources(h.fixture.projectDir, h.fixture.thesisRoot),
        () => new Date(),
      );
      const second = await h.call("keywords.infer.ask", { all: true });
      assert.deepEqual([second.batch, second.remaining], [total - 25, 0]);
    },
    { agent: fakeAgent(seen, async () => undefined) },
  );
});

test("inference prompt: names the metadata, the fields and that nothing is accepted", () => {
  const text = buildInferencePrompt("/p", { id: "thesis", root: "/p/lib", readOnly: false }, [
    {
      qualifiedRef: "thesis:S-1",
      title: "T",
      abstract: "A  b",
      venue: "V",
      subjects: ["S"],
      keywords: [],
    },
  ]);
  for (const part of [
    "- thesis: /p/lib",
    "thesis:S-1",
    "abstract: A b",
    "venue: V",
    "subjects: S",
    "quote",
    "empty keywords list",
    "Nothing is written",
  ])
    assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /gentle-pi|posture|\b(scout|worker|verifier|critic|judge|writer)\b/i);
});

test("groupings: a scripted model's two-order probes become agent proposals (unstable labelled); nothing is bound", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const ask = await h.call("keywords.groupings.ask", {});
      assert.ok(ask.keywordCount >= 2);
      await changed(h);
      assert.deepEqual(seen.pins, [PROPOSING_WORK]);
      assert.match(seen.prompts[0] ?? "", /two orders/);
      const { proposals } = await h.call("vocabulary.proposals.list", { state: "pending" });
      assert.equal(proposals.length, 1);
      assert.equal(proposals[0]?.origin, "agent");
      assert.equal(proposals[0]?.verdict, "unstable");
      assert.deepEqual(listConcepts(h.fixture.thesisRoot), []);
      assert.deepEqual(listInferredProposals(h.fixture.thesisRoot), []);
    },
    {
      agent: fakeAgent(seen, async (_t, root, workspace) => {
        await groupKeywordsInLibrary(
          {
            workspace,
            libraryRoot: root,
            groups: [
              {
                preferredLabel: "Finite element method",
                labels: ["FEM", "finite element method"],
                evidence: "FEM abbreviates the finite element method.",
                packet: "titles only",
                probes: [
                  { shownFirst: "FEM", outcome: "same_concept" },
                  { shownFirst: "finite element method", outcome: "different" },
                ],
              },
            ],
          },
          { model: HAIKU },
        );
      }),
    },
  );
});

test("groupings prompt names the library, the keywords with their use and that nothing is bound", () => {
  const text = buildGroupingsPrompt("/p", { id: "thesis", root: "/p/lib", readOnly: false }, [
    { label: "FEM", sources: 2 },
  ]);
  for (const part of [
    "- thesis: /p/lib",
    "FEM (2)",
    "two orders",
    "cannot_tell",
    "Nothing is bound",
  ])
    assert.ok(text.includes(part), part);
});

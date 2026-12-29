import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PiDriver } from "@kinquiria/driver";
import { listThemeProposals, proposeThemesInLibrary, readTaxonomy } from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";
import { INFERENCE_WORK } from "./keyword-inference.js";
import { errorOf, type Harness, importBibliography, withHarness } from "./test-support.js";

const HAIKU = "claude-haiku-5-5";

async function seed({ call, fixture }: Harness): Promise<void> {
  const bibtex = [
    `@article{a1,\n  title={Debonding of scarf joints},\n  author={Researcher, Example},\n  year={2021},\n  doi={10.5555/th.1},\n  abstract={We study cyclic loading of bonded joints and report the crack growth rate.},\n  keywords={Fatigue; Adhesive joints},\n  journal={Composite Structures}\n}`,
    `@article{a2,\n  title={Rainflow counting},\n  author={Researcher, Example},\n  year={2022},\n  doi={10.5555/th.2},\n  keywords={Fatigue; Rainflow}\n}`,
  ].join("\n\n");
  writeFileSync(join(fixture.projectDir, "th.bib"), bibtex);
  await importBibliography(call, "th.bib", "thesis");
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
          await act(
            text,
            /^- thesis: (.+)$/m.exec(text)?.[1] ?? "",
            /workspace: (.+)$/m.exec(text)?.[1] ?? "",
          );
        },
      };
      return driver;
    },
  };
}
const changed = async (h: Harness) => {
  for (let i = 0; i < 200 && !h.events.some((e) => e.event === "vocabulary.proposals.changed"); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
};
const refOf = (text: string) =>
  /^- (thesis:\S+)\n {2}title: Debonding of scarf joints/m.exec(text)?.[1] ?? "";

const proposal = (ref: string, over: Record<string, unknown> = {}) => ({
  name: "Fatigue of bonded joints",
  definition: "Cyclic loading of adhesive joints.",
  includes: ["Fatigue", "Adhesive joints"],
  rationale: "Two sources print Fatigue.",
  evidence: [{ ref, field: "abstract", quote: "cyclic loading of bonded joints" }],
  ...over,
});

/** Ask once and let the scripted model propose `make(ref)`. */
async function askWith(
  h: Harness,
  seen: { pins: unknown[]; prompts: string[] },
  before = 0,
): Promise<void> {
  const events = h.events.length;
  await h.call("taxonomy.themes.ask", {});
  for (let i = 0; i < 200 && seen.prompts.length <= before; i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  for (
    let i = 0;
    i < 200 && h.events.slice(events).every((e) => e.event !== "vocabulary.proposals.changed");
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 10));
}

test("with no model connected the ask is refused with the typed error and starts nothing", () =>
  withHarness(async ({ raw }) => {
    const error = errorOf(await raw("taxonomy.themes.ask", {}));
    assert.equal(error.code, "agent_unavailable");
    assert.match(error.message, /No agent is connected/);
  }));

test("a scripted model's grounded theme is a pending proposal routed as extraction; no theme is saved", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const ask = await h.call("taxonomy.themes.ask", {});
      // The fixture library has sources and keywords of its own besides the two seeded here.
      assert.ok(ask.keywordCount >= 3);
      assert.ok(ask.sampleCount >= 2);
      await changed(h);
      assert.deepEqual(seen.pins, [INFERENCE_WORK]);
      assert.match(seen.prompts[0] ?? "", /Fatigue \(2\)/);
      assert.match(seen.prompts[0] ?? "", /cyclic loading of bonded joints/);
      assert.match(seen.prompts[0] ?? "", /only proposes/);
      const { proposals } = await h.call("taxonomy.themes.list", {});
      assert.equal(proposals.length, 1);
      const [p] = proposals;
      assert.equal(p?.libraryId, "thesis");
      assert.equal(p?.name, "Fatigue of bonded joints");
      assert.deepEqual(p?.includes, ["fatigue", "adhesive joint"]);
      assert.equal(p?.model, HAIKU);
      assert.equal(p?.state, "pending");
      assert.equal(p?.evidence[0]?.field, "abstract");
      assert.deepEqual(
        readTaxonomy(h.fixture.thesisRoot).themes.filter((t) => !t.reserved),
        [],
      );
      assert.equal(
        (await h.call("taxonomy.themes.list", { state: "rejected" })).proposals.length,
        0,
      );
    },
    {
      agent: fakeAgent(seen, async (text, root, workspace) => {
        const out = await proposeThemesInLibrary(
          { workspace, libraryRoot: root, proposals: [proposal(refOf(text))] },
          { model: HAIKU },
        );
        assert.equal(out.recorded.length, 1);
      }),
    },
  );
});

test("a theme whose include is not a keyword of the library is not recorded", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      await askWith(h, seen);
      assert.deepEqual(listThemeProposals(h.fixture.thesisRoot), []);
    },
    {
      agent: fakeAgent(seen, async (text, root, workspace) => {
        const out = await proposeThemesInLibrary(
          {
            workspace,
            libraryRoot: root,
            proposals: [proposal(refOf(text), { includes: ["Fatigue", "Quantum gravity"] })],
          },
          { model: HAIKU },
        );
        assert.deepEqual(out.recorded, []);
        assert.match(out.rejected[0]?.reason ?? "", /not a keyword of this library/);
      }),
    },
  );
});

test("reject is logged with actor and time, and the same proposal is not proposed again", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  let second = "";
  await withHarness(
    async (h) => {
      await seed(h);
      await askWith(h, seen);
      const [first] = (await h.call("taxonomy.themes.list", {})).proposals;
      assert.ok(first);
      await h.call("taxonomy.themes.reject", { id: first.id });
      const [rejected] = (await h.call("taxonomy.themes.list", { state: "rejected" })).proposals;
      assert.match(rejected?.decidedBy ?? "", /^human:/);
      assert.ok(rejected?.decidedTs);
      assert.ok(h.events.some((e) => e.event === "vocabulary.proposals.changed"));
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.reject", { id: first.id })).code,
        "not_found",
      );
      await askWith(h, seen, 1);
      assert.match(second, /exists already/);
      assert.equal((await h.call("taxonomy.themes.list", {})).proposals.length, 1);
      // Undo: it waits again, with nobody's decision on it.
      await h.call("taxonomy.themes.reopen", { id: first.id });
      const [waiting] = (await h.call("taxonomy.themes.list", { state: "pending" })).proposals;
      assert.equal(waiting?.id, first.id);
      assert.equal(waiting?.decidedBy, undefined);
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.reopen", { id: first.id })).code,
        "not_found",
      );
    },
    {
      agent: fakeAgent(seen, async (text, root, workspace) => {
        const out = await proposeThemesInLibrary(
          { workspace, libraryRoot: root, proposals: [proposal(refOf(text))] },
          { model: HAIKU },
        );
        if (out.recorded.length === 0) second = out.rejected[0]?.reason ?? "";
      }),
    },
  );
});

test("saving a theme from a proposal marks it accepted in the same call; a failed save changes nothing", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      await askWith(h, seen);
      const [p] = (await h.call("taxonomy.themes.list", {})).proposals;
      assert.ok(p);
      const theme = { label: p.name, definition: p.definition, includes: p.includes };
      // A save that fails (unknown parent) writes nothing and the proposal stays pending.
      const failed = await h.raw("taxonomy.theme.save", {
        theme: { ...theme, parentId: "nope" },
        proposalId: p.id,
      });
      assert.ok("error" in failed && failed.error !== undefined);
      assert.equal(
        (await h.call("taxonomy.themes.list", { state: "pending" })).proposals.length,
        1,
      );
      assert.deepEqual(
        readTaxonomy(h.fixture.thesisRoot).themes.filter((t) => !t.reserved),
        [],
      );
      // An unknown proposal saves nothing either.
      const unknown = await h.raw("taxonomy.theme.save", { theme, proposalId: "TP-9999" });
      assert.equal(errorOf(unknown).code, "not_found");
      assert.deepEqual(
        readTaxonomy(h.fixture.thesisRoot).themes.filter((t) => !t.reserved),
        [],
      );
      const before = h.events.filter((e) => e.event === "taxonomy.changed").length;
      const saved = await h.call("taxonomy.theme.save", { theme, proposalId: p.id });
      assert.equal(saved.created, true);
      const [accepted] = (await h.call("taxonomy.themes.list", {})).proposals;
      assert.equal(accepted?.state, "accepted");
      assert.equal(accepted?.themeId, saved.themeId);
      assert.match(accepted?.decidedBy ?? "", /^human:/);
      assert.equal(readTaxonomy(h.fixture.thesisRoot).themes.filter((t) => !t.reserved).length, 1);
      assert.equal(h.events.filter((e) => e.event === "taxonomy.changed").length, before + 1);
      // A decided proposal cannot be used again.
      const again = await h.raw("taxonomy.theme.save", {
        theme: { ...theme, label: "Another" },
        proposalId: p.id,
      });
      assert.equal(errorOf(again).code, "not_found");
    },
    {
      agent: fakeAgent(seen, async (text, root, workspace) => {
        await proposeThemesInLibrary(
          { workspace, libraryRoot: root, proposals: [proposal(refOf(text))] },
          { model: HAIKU },
        );
      }),
    },
  );
});

test("ask is bounded and honest; a read-only library refuses ask, reject and save from a proposal", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.ask", { sourceRefs: ["thesis:S-9999"] })).code,
        "not_found",
      );
      const many = Array.from({ length: 26 }, (_, i) => `thesis:S-${i}`);
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.ask", { sourceRefs: many })).code,
        "invalid_params",
      );
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.ask", { libraryId: "lab-shared" })).code,
        "read_only_library",
      );
      assert.equal(
        errorOf(await h.raw("taxonomy.themes.reject", { id: "TP-0001", libraryId: "lab-shared" }))
          .code,
        "read_only_library",
      );
      const save = await h.raw("taxonomy.theme.save", {
        theme: { label: "X", definition: "d" },
        proposalId: "TP-0001",
        libraryId: "lab-shared",
      });
      assert.equal(errorOf(save).code, "read_only_library");
      assert.deepEqual(seen.pins, []);
    },
    { agent: fakeAgent(seen, async () => undefined) },
  );
});

test("asked about the references without a theme, it reads only those, and says so when there are none", async () => {
  const seen = { pins: [] as unknown[], prompts: [] as string[] };
  await withHarness(
    async (h) => {
      await seed(h);
      const { rows } = await h.call("library.sources", { libraryId: "thesis", limit: 500 });
      const refs = rows.map((row) => row.qualifiedRef);
      const { themeId } = await h.call("taxonomy.theme.save", {
        theme: { label: "Joints", definition: "Bonded joints.", includes: [], excludes: [] },
      });
      const first = rows.find((row) => row.title === "Debonding of scarf joints")?.qualifiedRef;
      assert.ok(first);
      await h.call("taxonomy.assign.add", { themeId, ref: first });
      const ask = await h.call("taxonomy.themes.ask", { withoutTheme: true });
      assert.equal(ask.sampleCount, refs.length - 1);
      for (let i = 0; i < 200 && seen.prompts.length === 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.doesNotMatch(seen.prompts[0] ?? "", /Debonding of scarf joints/);
      assert.match(seen.prompts[0] ?? "", /Rainflow counting/);
      for (const ref of refs)
        if (ref !== first) await h.call("taxonomy.assign.add", { themeId, ref });
      const none = errorOf(await h.raw("taxonomy.themes.ask", { withoutTheme: true }));
      assert.equal(none.code, "not_found");
      assert.match(none.message, /has a theme/);
    },
    { agent: fakeAgent(seen, async () => undefined) },
  );
});

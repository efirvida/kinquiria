/** Open problems on the wire (ADR-0017), against a library with PDFs: what a person writes, and what the agent proposes. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PiDriver } from "@kinquiria/driver";
import { proposeProblemInLibrary } from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";
import { errorOf, type Harness, markPassage, withHarness } from "./test-support.js";

const FIRST = "Fixture full text number 1 about wave propagation";
const SECOND = "Fixture full text number 2 about wave propagation";
const words = { text: "How waves cross a joint", scope: "Thin plates" };
const list = async ({ call }: Harness) => (await call("problems.list", {})).problems;
const agentSays = (
  { fixture }: Harness,
  quote: string,
  rest: { problem?: string; text?: string; scope?: string } = { text: "What the agent found" },
) =>
  proposeProblemInLibrary(
    {
      workspace: fixture.projectDir,
      libraryRoot: fixture.thesisRoot,
      ...rest,
      works: [
        {
          sourceId: "thesis:S-0002",
          relation: rest.problem === undefined ? "poses" : "resolves",
          page: 1,
          quote,
        },
      ],
    },
    { model: "claude-haiku-5-5" },
  );

test("a problem is written from a passage, a later work is added, and both open at their page", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    assert.deepEqual(await call("problems.list", {}), { problems: [], looking: false });
    const stated = await markPassage(h, FIRST);
    const { id } = await call("problems.save", {
      ...words,
      works: [{ note: stated.id, relation: "poses" }],
    });
    const [problem] = await list(h);
    assert.deepEqual(
      { ...problem, works: problem?.works.map(({ id: _id, ...work }) => work) },
      {
        id,
        ...words,
        proposed: false,
        themes: [],
        works: [
          {
            relation: "poses",
            ref: "thesis:S-0001",
            name: "Lovelace 2019",
            short: "Lovelace 2019",
            page: 1,
            quote: FIRST,
            found: true,
            proposed: false,
            retracted: false,
          },
        ],
      },
    );
    // The themes of a problem are those of the works that state it, not those of the later ones.
    const theme = async (label: string, ref: string) => {
      const { themeId } = await call("taxonomy.theme.save", {
        theme: { label, definition: `What is about ${label}` },
      });
      await call("taxonomy.assign.add", { ref, themeId });
      return { libraryId: "thesis", id: themeId, name: label };
    };
    const waves = await theme("Waves", "thesis:S-0001");
    await theme("Solvers", "thesis:S-0002");
    const later = await markPassage(h, SECOND, { qualifiedRef: "thesis:S-0002" });
    await call("problems.save", {
      id,
      ...words,
      scope: "Thick plates",
      works: [{ note: later.id, relation: "resolves" }],
    });
    const [changed] = await list(h);
    assert.equal(changed?.scope, "Thick plates");
    assert.deepEqual(changed?.themes, [waves]);
    assert.deepEqual(changed?.works.map((one) => one.relation).sort(), ["poses", "resolves"]);
    // The note cannot go while the problem rests on it.
    assert.equal(errorOf(await raw("annotations.delete", { id: stated.id })).code, "rejected");
    await call("problems.remove", { id });
    assert.deepEqual(await list(h), []);
  }));

test("words the paper does not have, and a problem nobody states, are refused and leave nothing", () =>
  withHarness(async (h) => {
    const wrong = await markPassage(h, "Words this paper never says");
    const right = await markPassage(h, FIRST);
    const save = async (works: { note: string; relation: "poses" | "resolves" }[]) =>
      errorOf(await h.raw("problems.save", { ...words, works }));
    assert.equal((await save([{ note: wrong.id, relation: "poses" }])).code, "rejected");
    assert.match((await save([{ note: right.id, relation: "resolves" }])).message, /not known/);
    assert.match((await save([])).message, /not known/);
    assert.deepEqual(await list(h), []);
  }));

test("what the agent proposes waits, says that no condition was stated, and is kept with the person's name", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    await assert.rejects(agentSays(h, "Words this paper never says"), /not found in its source/);
    const { id } = await agentSays(h, SECOND);
    const [proposed] = await list(h);
    assert.equal(proposed?.proposed, true);
    assert.equal(proposed?.scope, "Not stated in the source");
    await call("problems.keep", { id });
    assert.equal((await list(h))[0]?.proposed, false);
    assert.equal(errorOf(await raw("problems.keep", { id })).code, "rejected");
    const other = await agentSays(h, SECOND, { text: "Something else" });
    await call("problems.discard", { id: other.id });
    assert.equal((await list(h)).length, 1);
  }));

test("a work the agent proposes for a kept problem is kept alone", () =>
  withHarness(async (h) => {
    const stated = await markPassage(h, FIRST);
    const { id } = await h.call("problems.save", {
      ...words,
      works: [{ note: stated.id, relation: "poses" }],
    });
    await agentSays(h, SECOND, { problem: id });
    const work = (await list(h))[0]?.works.find((one) => one.proposed);
    assert.equal(work?.relation, "resolves");
    await h.call("problems.keep", { id, work: work?.id ?? "" });
    assert.deepEqual(
      (await list(h))[0]?.works.map((one) => one.proposed),
      [false, false],
    );
  }));

test("looking starts a task that names what can be read, and its end is announced", async () => {
  const prompts: string[] = [];
  let running: Harness | undefined;
  const agent: AgentOptions = {
    createDriver: (_dialog, _session, _work, _grounded, _choice, _facts, tools) => {
      const driver: PiDriver = {
        subscribe: () => () => undefined,
        steer: async () => undefined,
        abort: async () => undefined,
        dispose: async () => undefined,
        async prompt(text) {
          prompts.push(text);
          assert.ok(tools?.includes("problems_propose"));
          assert.ok(running);
          assert.equal((await running.call("problems.list", {})).looking, true);
          await agentSays(running, SECOND);
        },
      };
      return driver;
    },
  };
  await withHarness(
    async (h) => {
      running = h;
      await h.call("problems.look", {});
      for (let i = 0; i < 200 && (await h.call("problems.list", {})).looking; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal((await list(h)).length, 1);
      assert.match(prompts[0] ?? "", /- thesis: .+\n {2}- thesis:S-/);
      // The shared library is read-only: nothing can be proposed there, so it is not offered.
      assert.doesNotMatch(prompts[0] ?? "", /lab-shared/);
      assert.equal(errorOf(await h.raw("problems.look", { problem: "P-099" })).code, "not_found");
    },
    { agent },
  );
});

test("a second reader sees the page and the problem, and an answer that cannot be read is no check", () =>
  withHarness(async (h) => {
    const { call, fixture } = h;
    const stated = await markPassage(h, FIRST);
    const { id } = await call("problems.save", {
      ...words,
      works: [{ note: stated.id, relation: "poses" }],
    });
    const propose = (sourceId: string, quote: string, answer: string) => {
      const asked: string[] = [];
      return proposeProblemInLibrary(
        {
          workspace: fixture.projectDir,
          libraryRoot: fixture.thesisRoot,
          problem: id,
          works: [{ sourceId, relation: "resolves", page: 1, quote }],
        },
        {
          model: "claude-haiku-5-5",
          reader: {
            model: "claude-haiku-5-5",
            complete: async (_rules, user) => {
              asked.push(user);
              return answer;
            },
          },
        },
      ).then(() => asked.join());
    };
    const asked = await propose(
      "S-0002",
      SECOND,
      'Here: {"answer":"no","reason":"It only names the topic."}',
    );
    assert.match(asked, /How waves cross a joint[\s\S]*Thin plates[\s\S]*The page:\n.*number 2/);
    await propose("S-0003", "Fixture full text number 3 about wave propagation", "I would say yes");
    const works = (await list(h))[0]?.works.filter(({ relation }) => relation === "resolves");
    assert.deepEqual(
      works?.map(({ ref, reading }) => [ref, reading]),
      [
        ["thesis:S-0002", { outcome: "fail", reason: "It only names the topic." }],
        ["thesis:S-0003", undefined],
      ],
    );
  }));

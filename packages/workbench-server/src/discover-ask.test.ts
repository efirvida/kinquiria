import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askConstraints,
  buildAskPrompt,
  buildReassessPrompt,
  buildScreenExpansionPrompt,
} from "./discover-ask.js";

test("Ask prompt declares workspace, options, lazy capabilities and the person-only import rule", () => {
  const prompt = buildAskPrompt(
    "/tmp/research-project",
    {
      question: "Which fatigue models?",
      yearFrom: 2015,
      yearTo: 2024,
      providers: ["openalex", "crossref"],
      concepts: true,
    },
    "s42",
  );
  assert.ok(prompt.includes('Pass sessionId: "s42" to every discover_run call'));
  for (const text of [
    "/tmp/research-project",
    "workspace",
    "Which fatigue models?",
    "2015",
    "2024",
    "openalex",
    "crossref",
    "concepts",
    "capability_describe",
    "discover_run",
    "discover_get",
    "discover_judge",
    "discover_status",
    "discover_import",
    "discover_expand",
    "discover_screen",
    "independent and blind",
    "Never import",
    "person's action",
    "proposals",
    "AND",
    "OR",
    "NOT",
    "field prefixes",
    "Crossref",
  ])
    assert.ok(prompt.includes(text), text);
});

test("screening has no limit unless the person sets one", () => {
  const free = buildAskPrompt("/p", { question: "q" }, "s1");
  assert.match(free, /screen EVERY work of the run/);
  assert.ok(!/limit \d/.test(free));
  assert.ok(!free.includes("at most 40"));
  const zero = buildAskPrompt("/p", { question: "q", screenLimit: 0 }, "s1");
  assert.match(zero, /screen EVERY work/);
  const capped = buildAskPrompt("/p", { question: "q", screenLimit: 75 }, "s1");
  // A third of the person's limit is kept for the refinement round, or the first screening uses it all and the
  // round can never run.
  assert.match(capped, /limit 50/);
  assert.ok(!/limit 75/.test(capped));
  assert.match(capped, /at most 75 works/);
  assert.match(capped, /25 are kept for the refinement round/);
  assert.match(buildAskPrompt("/p", { question: "q", screenLimit: 5 }, "s1"), /limit 4\b/);
  // Too small a limit to share: the first screening takes all of it.
  const two = buildAskPrompt("/p", { question: "q", screenLimit: 2 }, "s1");
  assert.match(two, /limit 2\b/);
  assert.ok(!two.includes("kept for the refinement round"));
  // Nobody reads abstracts by hand any more: one reader would see many works.
  assert.match(capped, /do NOT read abstracts yourself/i);
});

test("the person's constraints for a session are what the tools will enforce, bounded and only when set", () => {
  assert.equal(askConstraints({ question: "q" }), undefined);
  assert.equal(askConstraints({ question: "q", screenLimit: 0 }), undefined);
  assert.equal(askConstraints({ question: "q", include: "  ", exclude: "" }), undefined);
  assert.deepEqual(
    askConstraints({
      question: "q",
      yearFrom: 2015,
      yearTo: 2024,
      providers: ["openalex"],
      screenLimit: 40,
      include: " bonded joints ",
      exclude: "wind",
    }),
    {
      yearFrom: 2015,
      yearTo: 2024,
      providers: ["openalex"],
      screenLimit: 40,
      include: "bonded joints",
      exclude: "wind",
    },
  );
  assert.throws(() => askConstraints({ question: "q", include: "x".repeat(1001) }), /1000/);
});

test("the agent is told to do one refinement round, and when to skip it", () => {
  const prompt = buildAskPrompt("/p", { question: "q" }, "s7");
  assert.match(prompt, /ONE refinement round/);
  assert.match(prompt, /discover_get/);
  assert.match(prompt, /verdict "relevant"/);
  assert.match(prompt, /keywords/);
  assert.match(prompt, /at most 3 new queries/);
  assert.match(prompt, /terms you had not used/);
  assert.match(prompt, /only the new works/);
  assert.match(prompt, /novelty/);
  assert.match(prompt, /sample/);
  assert.match(prompt, /no work was judged relevant/);
  assert.match(prompt, /discover_status[^.]*"s7"/);
  assert.match(prompt, /then stop/i);
  const capped = buildAskPrompt("/p", { question: "q", screenLimit: 20 }, "s7");
  assert.match(capped, /left is 0/);
});

test("the person's criteria are said to be applied by the screening, not copied into the agent's hands", () => {
  const prompt = buildAskPrompt("/p", { question: "q", include: "bonded joints" }, "s1");
  assert.match(prompt, /criteria/i);
  assert.match(prompt, /applied by discover_screen/);
  assert.ok(!prompt.includes("bonded joints"));
  assert.ok(!/criteria/i.test(buildAskPrompt("/p", { question: "q" }, "s1")));
});

test("re-assess names one work, reads its abstract and records one proposal with the abstract packet", () => {
  const prompt = buildReassessPrompt("/p", { key: "doi:10.1/x", question: "Which models?" });
  for (const text of [
    "/p",
    "Which models?",
    '"doi:10.1/x"',
    "discover_get",
    "discover_judge",
    "with_abstract",
    "no abstract",
    "Never import",
  ])
    assert.ok(prompt.includes(text), text);
  assert.ok(!prompt.includes("discover_screen") && !prompt.includes("discover_run"));
});

test("screening an expansion calls discover_screen once with the expansion id and never imports", () => {
  const prompt = buildScreenExpansionPrompt("/p", {
    expansionId: "E-0003",
    question: "Which models?",
  });
  for (const text of [
    "/p",
    "Which models?",
    '"E-0003"',
    "discover_screen",
    "exactly once",
    "Never import",
    "never accept",
    "proposals",
  ])
    assert.ok(prompt.includes(text), text);
  assert.ok(!prompt.includes('runId "') && !prompt.includes("discover_run"));
});

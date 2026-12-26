/** A person's evidence and comments on a claim (ADR-0056 decision 9, amendment 2026-12-24), against a library with PDFs. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutRelative } from "@kinquiria/core";
import { errorOf, markPassage as mark, withHarness } from "./test-support.js";

const FOUND = "Fixture full text number 1 about wave propagation";

test("a claim written from a passage is a person's draft with its passage found, and the person accepts it", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    const passage = await mark(h, FOUND);
    const listed = (await call("ledger.passages", {})).passages.find((p) => p.note === passage.id);
    assert.deepEqual(listed, {
      note: passage.id,
      path: passage.notePath,
      ref: "thesis:S-0001",
      source: "Lovelace 2019",
      page: 1,
      quote: FOUND,
    });
    const { id } = await call("ledger.claim.save", {
      text: "Waves propagate.",
      evidence: [{ note: passage.id, relation: "supports" }],
    });
    const draft = await call("ledger.claim", { id });
    assert.equal(draft.status, "draft");
    assert.equal(draft.drafter, undefined, "the person wrote it, not what looked for the passage");
    assert.deepEqual(
      draft.evidence.map(({ relation, target, page, quote, validity }) => [
        relation,
        target.ref,
        page,
        quote,
        validity.outcome,
      ]),
      [["supports", "thesis:S-0001", "1", FOUND, "pass"]],
    );
    assert.equal(draft.states["semantic-support"], "not_run");
    // The note cannot go while the claim rests on it.
    const kept = errorOf(await raw("annotations.delete", { id: passage.id }));
    assert.equal(kept.code, "rejected");
    assert.deepEqual((await call("notes.read", { path: passage.notePath })).backlinks, [
      { kind: "claim", path: id, title: "Waves propagate." },
    ]);

    await call("ledger.claim.accept", { id });
    const accepted = await call("ledger.claim", { id });
    assert.equal(accepted.status, "promoted");
    assert.equal(accepted.states["locator-validity"], "pass");
    assert.equal(accepted.versions[0]?.byYou, true);
  }));

test("a passage that is not in the text stays on the draft, says so, and keeps it from being accepted", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    const wrong = await mark(h, "Words this paper never says");
    const right = await mark(h, FOUND, { text: "What I make of it" });
    const { id } = await call("ledger.claim.save", {
      text: "A claim",
      evidence: [{ note: wrong.id, relation: "supports" }],
    });
    // A note is named by its file too.
    await call("ledger.claim.evidence", {
      id,
      evidence: { note: right.notePath, relation: "refutes" },
    });
    const draft = await call("ledger.claim", { id });
    assert.deepEqual(
      draft.evidence.map(({ relation, validity }) => [relation, validity.outcome]),
      [
        ["supports", "inconclusive"],
        ["refutes", "pass"],
      ],
    );
    assert.deepEqual([draft.supporting, draft.refuting], [1, 1]);
    assert.equal(draft.states["locator-validity"], "inconclusive");
    assert.match(errorOf(await raw("ledger.claim.accept", { id })).message, /every passage/);
    // The same passage is not evidence twice, and a refusal changes nothing.
    const twice = { id, evidence: { note: right.id, relation: "supports" } } as const;
    assert.match(errorOf(await raw("ledger.claim.evidence", twice)).message, /already evidence/);

    await call("ledger.claim.save", {
      id,
      text: "A claim",
      without: [draft.evidence[0]?.id as string],
    });
    await call("ledger.claim.accept", { id });
    const accepted = await call("ledger.claim", { id });
    assert.deepEqual(
      accepted.evidence.map(({ relation }) => relation),
      ["refutes"],
    );

    // An accepted claim takes only passages that were found; its evidence stays.
    const add = (note: string) =>
      raw("ledger.claim.evidence", { id, evidence: { note, relation: "mentions" } });
    assert.match(errorOf(await add(wrong.id)).message, /only passages that were found/);
    const more = await mark(h, "Adaptive mesh refinement");
    assert.ok((await add(more.id)).ok);
    const evidence = (await call("ledger.claim", { id })).evidence;
    assert.deepEqual(evidence.map(({ validity }) => validity.outcome).sort(), ["pass", "pass"]);
    const without = [evidence[0]?.id as string];
    const kept = errorOf(await raw("ledger.claim.save", { id, text: "A claim", without }));
    assert.match(kept.message, /stays in the record/);
  }));

test("several passages are accepted together, and looking for them again changes nothing", () =>
  withHarness(async (h) => {
    const { call } = h;
    const one = await mark(h, FOUND);
    const two = await mark(h, "Adaptive mesh refinement");
    const { id } = await call("ledger.claim.save", {
      text: "Two passages",
      evidence: [
        { note: one.id, relation: "supports" },
        { note: two.id, relation: "mentions" },
      ],
    });
    assert.deepEqual(await call("ledger.claim.look", { id }), { looked: 2, missing: 0 });
    await call("ledger.claim.accept", { id });
    const { evidence, checks } = await call("ledger.claim", { id });
    assert.deepEqual(
      evidence.map(({ target, validity }) => [target.title, validity.outcome]),
      [
        ["Lovelace 2019", "pass"],
        ["Lovelace 2019", "pass"],
      ],
    );
    assert.equal(checks.length, 2);
    assert.equal((await call("ledger.records", {})).sources[0]?.name, "Lovelace 2019");
  }));

test("a note that is not on a passage of a library reference is no evidence, and nothing is left behind", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    const file = await mark(h, "anything", { path: "papers/known.pdf", text: "On a project file" });
    const free = await call("references.create", {
      from: "notebook",
      title: "Free",
      text: "Mine",
      tags: [],
    });
    const listed = (await call("ledger.passages", {})).passages.map(({ note }) => note);
    for (const note of [file.id, free.path, `${layoutRelative("notes")}/nothing.md`]) {
      assert.ok(!listed.includes(note));
      const refused = errorOf(
        await raw("ledger.claim.save", {
          text: "A claim",
          evidence: [{ note, relation: "supports" }],
        }),
      );
      assert.match(refused.message, /not on one/);
    }
    assert.deepEqual((await call("ledger.claims", {})).claims, []);
  }));

test("a person comments on a claim, answers, closes and opens it again; a discarded draft takes its comments with it", () =>
  withHarness(async ({ call, raw }) => {
    const { id } = await call("ledger.claim.save", { text: "A claim" });
    await call("ledger.claim.comment", { id, text: "  Which adhesive?  " });
    const comments = async () => (await call("ledger.claim", { id })).comments;
    const comment = (await comments())[0]?.id as string;
    assert.deepEqual(
      (await comments()).map(({ text, status, byYou }) => [text, status, byYou]),
      [["Which adhesive?", "open", true]],
    );
    const { counts, claims } = await call("ledger.claims", {});
    assert.equal(counts.openFindings, 1);
    assert.deepEqual(claims[0]?.findings, { open: 1, total: 1 });
    const mark = (status: string) => raw("ledger.claim.comment.mark", { id, comment, status });
    assert.match(errorOf(await mark("closed")).message, /open cannot be closed/);
    for (const status of ["answered", "open", "answered", "closed", "open"]) {
      assert.ok((await mark(status)).ok, status);
      assert.equal((await comments())[0]?.status, status);
    }
    assert.equal(errorOf(await raw("ledger.claim.comment", { id, text: " " })).code, "rejected");
    // The next claim takes the id, and none of what was said about the one before.
    await call("ledger.claim.discard", { id });
    assert.equal((await call("ledger.claim.save", { text: "Another" })).id, id);
    assert.deepEqual(await comments(), []);
  }));

test("comments are no part of the record: an accepted claim with one has nothing damaged and no new version", () =>
  withHarness(async (h) => {
    const { call } = h;
    const { id } = await call("ledger.claim.save", {
      text: "A claim",
      evidence: [{ note: (await mark(h, FOUND)).id, relation: "supports" }],
    });
    await call("ledger.claim.accept", { id });
    await call("ledger.claim.comment", { id, text: "Check the units" });
    assert.deepEqual((await call("ledger.claims", {})).damaged, []);
    const claim = await call("ledger.claim", { id });
    assert.deepEqual([claim.revision, claim.versions.length, claim.comments.length], [1, 1, 1]);
    // It is still a ledger a person can write on.
    await call("ledger.claim.save", { id, text: "A better claim" });
    assert.equal((await call("ledger.claim", { id })).revision, 2);
  }));

test("a claim says what would show it false, as part of the record, and where somebody looked against it, beside it", () =>
  withHarness(async (h) => {
    const { call, raw } = h;
    const { id } = await call("ledger.claim.save", {
      text: "A claim",
      falseIf: " a slope above 3 ",
      evidence: [{ note: (await mark(h, FOUND)).id, relation: "supports" }],
    });
    const read = () => call("ledger.claim", { id });
    assert.equal((await read()).falseIf, "a slope above 3");
    await call("ledger.claim.accept", { id });
    assert.equal(errorOf(await raw("ledger.claim.searched", { id, where: " " })).code, "rejected");
    await call("ledger.claim.searched", { id, where: " OpenAlex, 84 works " });
    await call("ledger.claim.comment", { id, text: "Check the units" });
    const claim = await read();
    assert.deepEqual(
      claim.searches.map(({ where, byYou }) => [where, byYou]),
      [["OpenAlex, 84 works", true]],
    );
    // A search is no comment that waits for an answer, and it changes no version.
    assert.deepEqual([claim.revision, claim.comments.length, claim.findings.open], [1, 1, 1]);
    await call("ledger.claim.save", { id, text: "A claim", falseIf: "a slope above 3" });
    assert.equal((await read()).revision, 1);
    await call("ledger.claim.save", { id, text: "A claim", falseIf: "a slope above 4" });
    assert.deepEqual([(await read()).revision, (await read()).falseIf], [2, "a slope above 4"]);
    assert.deepEqual((await call("ledger.claims", {})).damaged, []);
  }));

import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { seedLedger } from "./ledger-test-fixture.js";
import { errorOf, withHarness } from "./test-support.js";

test("ledger.claims is empty while no library holds a claim", () =>
  withHarness(async ({ call }) => {
    const result = await call("ledger.claims", {});
    assert.deepEqual(result.claims, []);
    assert.equal(result.counts.claims, 0);
  }));

test("ledger.claims lists the claims with a state per dimension and counts without a score", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const { truncated, claims, counts } = await call("ledger.claims", {});
    assert.equal(truncated, false);
    assert.equal(claims.length, 24);
    assert.equal(counts.claims, 24);
    assert.equal(counts.byStatus.draft + counts.byStatus.promoted, 24);
    assert.equal(counts.byStatus.draft, 4);
    const byId = new Map(claims.map((claim) => [claim.id, claim]));
    const c004 = byId.get("C-004");
    assert.equal(c004?.status, "promoted");
    assert.equal(c004?.revision, 3);
    assert.equal(c004?.supporting, 2);
    assert.deepEqual(c004?.states, {
      "locator-validity": "pass",
      "semantic-support": "inconclusive",
      "execution-reproduction": "not_run",
      "methodological-assessment": "not_run",
    });
    assert.equal(c004?.last?.dimension, "semantic-support");
    assert.equal(c004?.last?.by, "agent panel");
    // The claim with a failing check on a revision the claim has left: that check is history, not its state.
    assert.equal(byId.get("C-011")?.states["semantic-support"], "not_run");
    assert.equal(byId.get("C-011")?.refuting, 2);
    assert.equal(byId.get("C-019")?.status, "draft");
    assert.equal(byId.get("C-019")?.drafter, "locator-check 0.4");
    // The draft was staged with its locator check, so it is not "no check yet"; one staged without is.
    assert.equal(byId.get("C-019")?.last?.dimension, "locator-validity");
    assert.equal(byId.get("C-015")?.last, undefined);
    assert.equal(byId.get("C-015")?.drafter, undefined);
    assert.deepEqual(Object.keys(counts.byDimension["semantic-support"]).sort(), [
      "fail",
      "inconclusive",
      "not_run",
      "pass",
    ]);
    assert.equal(counts.byKind.claim, 20);
  }));

test("ledger.claim reads the evidence with its locator and validity, every check and the findings", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const claim = await call("ledger.claim", { id: "C-011" });
    assert.equal(claim.revision, 4);
    assert.equal(claim.evidence.length, 3);
    assert.deepEqual(
      claim.evidence.map((line) => [
        line.relation,
        line.page,
        line.target.id,
        line.target.title !== undefined,
      ]),
      [
        ["supports", "6", "S-0001", true],
        ["refutes", "7", "S-0001", true],
        ["refutes", "8", "S-0001", true],
      ],
    );
    assert.equal(claim.evidence[0]?.validity.outcome, "pass");
    assert.equal(claim.evidence[1]?.validity.outcome, "not_run");
    assert.match(claim.evidence[0]?.quote ?? "", /C-011, link 1/);
    const stale = claim.checks.find((check) => check.dimension === "semantic-support");
    assert.equal(stale?.current, false);
    assert.equal(stale?.by, "Tomás Herrera");
    assert.deepEqual(
      claim.findingList.map((finding) => [finding.by, finding.status, finding.raisedOn]),
      [["Tomás Herrera", "addressed", 1]],
    );
    const confirmed = await call("ledger.claim", { id: "C-021" });
    assert.deepEqual(
      confirmed.findingList.map((finding) => [
        finding.status,
        finding.raisedOn,
        finding.confirmedOn,
      ]),
      [["confirmed", 1, 4]],
    );
    const draft = await call("ledger.claim", { id: "C-019" });
    assert.equal(draft.status, "draft");
    assert.equal(draft.evidence.length, 1);
    assert.equal(draft.evidence[0]?.validity.outcome, "pass");
    assert.deepEqual(draft.findingList, []);
    assert.ok(draft.stagedAt);
  }));

test("ledger.claim refuses an id no ledger has, and an empty one", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    assert.equal(errorOf(await raw("ledger.claim", { id: "C-999" })).code, "not_found");
    assert.equal(errorOf(await raw("ledger.claim", { id: "" })).code, "invalid_params");
    assert.equal(
      errorOf(await raw("ledger.claim", { id: "C-004", extra: 1 })).code,
      "invalid_params",
    );
    assert.ok(await call("ledger.claim", { id: "C-004" }));
  }));

test("the ledger methods read and never write: no file of the ledger changes", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const snapshot = () =>
      (readdirSync(fixture.thesisRoot, { recursive: true }) as string[])
        .filter((name) => !statSync(join(fixture.thesisRoot, name)).isDirectory())
        .sort()
        .map((name) => [name, readFileSync(join(fixture.thesisRoot, name), "utf8")]);
    const before = snapshot();
    await call("ledger.claims", {});
    await call("ledger.claim", { id: "C-004" });
    assert.deepEqual(snapshot(), before);
  }));

test("a commit to the ledger is announced once as ledger.changed", () =>
  withHarness(async ({ call, events, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    await call("ledger.claims", {});
    const journal = join(fixture.thesisRoot, "ledger", "events.jsonl");
    appendFileSync(journal, "\n");
    appendFileSync(journal, "\n");
    for (
      let attempt = 0;
      attempt < 40 && !events.some((e) => e.event === "ledger.changed");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(events.filter((event) => event.event === "ledger.changed").length, 1);
  }));

test("the first ledger of a library that had none is announced", () =>
  withHarness(async ({ call, events, fixture }) => {
    assert.equal((await call("ledger.claims", {})).claims.length, 0);
    await seedLedger(fixture.thesisRoot);
    for (
      let attempt = 0;
      attempt < 40 && !events.some((e) => e.event === "ledger.changed");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(events.some((event) => event.event === "ledger.changed"));
    assert.equal((await call("ledger.claims", {})).claims.length, 24);
  }));

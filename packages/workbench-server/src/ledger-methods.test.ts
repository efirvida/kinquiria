import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { recordCheck } from "@kinquiria/ledger";
import { createClaimPort } from "./claim-port.js";
import { writeReference } from "./kq-test-support.js";
import { seedLedger } from "./ledger-test-fixture.js";
import { listReferences } from "./reference-index.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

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
        ["supports", "6", "S-0003", true],
        ["refutes", "7", "S-0004", true],
        ["refutes", "8", "S-0002", true],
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
    assert.equal(draft.evidence.length, 2);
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

test(
  "a person writes a claim, accepts a draft with its passage found, and a new version loses its checks",
  { timeout: 180_000 },
  () =>
    withHarness(async ({ call, raw, fixture }) => {
      await seedLedger(fixture.thesisRoot);
      const { id } = await call("ledger.claim.save", {
        text: " A new sentence ",
        scope: "Coupons",
      });
      assert.equal(id, "C-038");
      const mine = await call("ledger.claim", { id });
      assert.deepEqual(
        [mine.status, mine.text, mine.scope],
        ["draft", "A new sentence", "Coupons"],
      );
      assert.deepEqual(mine.evidence, []);
      assert.equal(mine.drafter, undefined);
      // With no passage nobody accepts it; a check waits for the acceptance; an empty sentence is no claim.
      assert.match(errorOf(await raw("ledger.claim.accept", { id })).message, /passage/);
      const check = { id, dimension: "semantic-support", outcome: "pass", reason: "" } as const;
      assert.equal(errorOf(await raw("ledger.claim.check", check)).code, "rejected");
      assert.equal(errorOf(await raw("ledger.claim.save", { text: " " })).code, "rejected");
      await call("ledger.claim.save", { id, text: "Another sentence" });
      const changed = await call("ledger.claim", { id });
      assert.deepEqual([changed.text, changed.scope], ["Another sentence", undefined]);
      await call("ledger.claim.discard", { id });
      assert.equal(errorOf(await raw("ledger.claim", { id })).code, "not_found");

      await call("ledger.claim.accept", { id: "C-019" });
      const accepted = await call("ledger.claim", { id: "C-019" });
      assert.equal(accepted.status, "promoted");
      assert.equal(accepted.states["locator-validity"], "pass");
      assert.deepEqual(
        accepted.versions.map((version) => [version.revision, version.byYou]),
        [[1, true]],
      );
      assert.equal(errorOf(await raw("ledger.claim.discard", { id: "C-019" })).code, "rejected");

      await call("ledger.claim.check", {
        id: "C-007",
        dimension: "methodological-assessment",
        outcome: "fail",
        reason: "One side only.",
        limitation: "Not the scarf joints.",
      });
      const failed = await call("ledger.claim", { id: "C-007" });
      assert.equal(failed.states["methodological-assessment"], "fail");
      const line = failed.checks.find((one) => one.reason === "One side only.");
      assert.deepEqual(
        [line?.byYou, line?.reason, line?.limitations, line?.revision],
        [true, "One side only.", ["Not the scarf joints."], 5],
      );
      await call("ledger.claim.save", { id: "C-007", text: "Another reading" });
      const next = await call("ledger.claim", { id: "C-007" });
      assert.equal(next.revision, 6);
      assert.equal(next.states["methodological-assessment"], "not_run");
      assert.equal(next.states["locator-validity"], "pass");
      assert.equal(next.findingList[0]?.status, "addressed");
    }),
);

test("a check the agent made is kept with its name, on the claim as it is now", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    await recordCheck(
      fixture.thesisRoot,
      "C-007",
      {
        dimension: "methodological-assessment",
        outcome: "inconclusive",
        reason: "The slopes were not compared.",
        limitations: ["Coupons only."],
        model: "a-model",
      },
      { actor: "person", now: new Date("2026-12-27T10:00:00.000Z") },
    );
    const { checks, revision, states } = await call("ledger.claim", { id: "C-007" });
    const made = checks.find(({ reason }) => reason === "The slopes were not compared.");
    assert.deepEqual(
      [made?.by, made?.byAgent, made?.byYou, made?.current, made?.revision],
      ["a-model", true, undefined, true, revision],
    );
    assert.equal(states["methodological-assessment"], "inconclusive");
  }));

test("a source is marked as retracted, and its claims say so", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const before = await call("ledger.records", {});
    assert.deepEqual(
      before.sources.map(({ name }) => name),
      ["Okonkwo et al. 2019", "Haverkamp et al. 2018", "Duarte et al. 2023", "Moreau et al. 2017"],
    );
    // A draft rests on its source as an accepted claim does.
    assert.deepEqual(before.sources[3]?.claims, ["C-011", "C-019"]);
    assert.deepEqual(
      before.runs.map(({ name, claims }) => [name, claims]),
      [["fatigue-sn-fit", ["C-007"]]],
    );
    assert.deepEqual(
      before.results.map(({ name, madeBy }) => [name, madeBy]),
      [["Life ratio against thickness", "fatigue-sn-fit"]],
    );
    const ref = before.sources[1]?.ref as string;
    await call("ledger.source.retract", { ref, reason: "The journal withdrew it." });
    const source = (await call("ledger.records", {})).sources[1];
    assert.deepEqual(source?.retracted, { reason: "The journal withdrew it.", byYou: true });
    const { claims } = await call("ledger.claims", {});
    assert.equal(claims.find((claim) => claim.id === "C-011")?.retracted, true);
    assert.equal(claims.find((claim) => claim.id === "C-015")?.retracted, false);
    const claim = await call("ledger.claim", { id: "C-011" });
    assert.equal(claim.evidence[0]?.target.retracted, true);
    assert.equal(claim.evidence[0]?.target.ref, ref);
    assert.equal(
      errorOf(await raw("ledger.source.retract", { ref: "thesis:nobody", reason: "x" })).code,
      "not_found",
    );
  }));

test("a claim changed outside the application is listed as recorded, and settled either way", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const { readFileSync, writeFileSync } = await import("node:fs");
    const file = join(fixture.thesisRoot, "claims", "C-012.json");
    const recorded = readFileSync(file, "utf8");
    const tampered = recorded.replace("no significant", "a small");
    writeFileSync(file, tampered);
    const { claims, damaged } = await call("ledger.claims", {});
    assert.match(claims.find((claim) => claim.id === "C-012")?.text ?? "", /no significant/);
    assert.equal(damaged.length, 1);
    assert.match(damaged[0]?.current ?? "", /a small/);
    await call("ledger.claim.settle", { id: "C-012", keep: false });
    assert.equal(readFileSync(file, "utf8"), recorded);
    writeFileSync(file, tampered);
    await call("ledger.claim.settle", { id: "C-012", keep: true });
    const after = await call("ledger.claims", {});
    assert.deepEqual(after.damaged, []);
    const kept = after.claims.find((claim) => claim.id === "C-012");
    assert.match(kept?.text ?? "", /a small/);
    assert.equal(kept?.revision, 3);
    assert.equal(kept?.states["semantic-support"], "not_run");
  }));

test("looking for a passage again says how many had no PDF to look in", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    assert.deepEqual(await call("ledger.claim.look", { id: "C-011" }), { looked: 0, missing: 3 });
  }));

test("a table the person kept is evidence of a claim: admitted when it is used, found by its hash, and never followed", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const place = { cellIndex: 1, output: 0 };
    const gives = (cycles: number) => {
      const path = join(fixture.projectDir, fixture.notebook);
      const notebook = JSON.parse(readFileSync(path, "utf8"));
      notebook.cells[1].outputs[0].data["text/html"] =
        `<table><tr><th>cycles</th></tr><tr><td>${cycles}</td></tr></table>`;
      writeFileSync(path, JSON.stringify(notebook));
    };
    gives(5);
    // As the notebook does it: the output is kept, and a reference with its title is made from it.
    const keep = async (title: string) => {
      const { artifact } = await call("notebook.keepOutput", { path: fixture.notebook, ...place });
      await call("references.create", {
        from: "notebook",
        title,
        text: "",
        tags: [],
        anchor: { notebook: fixture.notebook, ...place, artifact: artifact.name },
      });
      const made = listReferences(fixture.projectDir).find((one) => one.title === title);
      return {
        reference: made?.id as string,
        artifact: { path: `.kinquiria/kept-outputs/files/${artifact.file}`, hash: artifact.hash },
      };
    };
    const { reference, artifact } = await keep("Lives of the coupons");
    const admitted = join(fixture.thesisRoot, "artifacts", `${reference}.json`);
    assert.equal(existsSync(admitted), false, "keeping it puts nothing in the ledger");

    const evidence = { result: reference, relation: "supports" } as const;
    const { id } = await call("ledger.claim.save", { text: "It holds", evidence: [evidence] });
    const read = async (claim = id) =>
      (await call("ledger.claim", { id: claim })).evidence.find(
        ({ target }) => target.kind === "artifact",
      );
    const line = await read();
    assert.deepEqual(line?.target, {
      kind: "artifact",
      id: reference,
      title: "Lives of the coupons",
      file: artifact.path,
      from: line?.target.from,
      notebook: line?.target.notebook,
    });
    assert.match(line?.target.from ?? "", /, cell 2$/);
    assert.match(line?.target.notebook ?? "", /\.ipynb$/);
    assert.equal(line?.validity.outcome, "pass");
    assert.deepEqual(JSON.parse(readFileSync(admitted, "utf8")).byteHash, artifact.hash);
    assert.match(
      errorOf(await raw("ledger.claim.evidence", { id, evidence })).message,
      /That result is already evidence/,
    );
    await call("ledger.claim.accept", { id });
    assert.equal((await call("ledger.claim", { id })).status, "promoted");
    // Under a second claim it is the same record, and the records of the ledger name both.
    await call("ledger.claim.evidence", { id: "C-007", evidence });
    const { results } = await call("ledger.records", {});
    assert.deepEqual(results.find((one) => one.id === reference)?.claims, ["C-007", id]);

    for (const wrong of [
      { relation: "supports" },
      { relation: "supports", result: reference, note: "x" },
      { relation: "supports", result: "R-00000000" },
    ] as const)
      assert.equal(
        errorOf(await raw("ledger.claim.evidence", { id, evidence: wrong })).code,
        "rejected",
      );

    // The file changes: the claim says it was not found, and stays as it was accepted.
    const file = join(fixture.projectDir, artifact.path);
    const bytes = readFileSync(file);
    writeFileSync(file, "a,b\n9,9\n");
    await call("ledger.claim.look", { id });
    assert.deepEqual((await read())?.validity, {
      outcome: "fail",
      reason: `${artifact.path.split("/").at(-1)} changed since it was kept.`,
    });
    writeFileSync(file, bytes);
    await call("ledger.claim.look", { id });
    const found = await call("ledger.claim", { id });
    assert.equal(found.states["locator-validity"], "pass");
    assert.ok(found.checks.every((check) => check.older === undefined));
    assert.equal((await read())?.target.newer, undefined);

    // The cell gives something else and it is kept: the claim goes on with what it had, and says there is a newer one.
    // The clock of the harness stands still, so the first one is put a day before.
    const kept = `${artifact.path.split("/").at(-1)}.artifact.json`;
    const record = layoutPath(fixture.projectDir, "keptOutputRecords", kept);
    const createdAt = "2020-01-01T00:00:00.000Z";
    const older = { ...JSON.parse(readFileSync(record, "utf8")), createdAt };
    writeFileSync(record, JSON.stringify(older));
    gives(7);
    const later = await keep("Lives, again");
    assert.notEqual(later.reference, reference);
    assert.equal((await read())?.target.newer, "Lives, again");
    // Both files are read as files, so they can be compared.
    for (const path of [(await read())?.target.file, (await read())?.target.newerFile])
      assert.equal((await call("files.read2", { path: path as string })).kept, true, path);
    assert.equal((await read())?.target.id, reference);

    // Both claims that rest on it wait for the person, until they check one again.
    const waiting = async () =>
      (await call("ledger.waiting", {})).claims.map((one) => [one.id, one.why]);
    assert.deepEqual(await waiting(), [
      ["C-007", ["newer"]],
      [id, ["newer"]],
    ]);
  }));

test("a claim waits when its source is retracted after the person checked it, and a later check takes it out", () =>
  withHarness(
    async ({ call, fixture }) => {
      await seedLedger(fixture.thesisRoot);
      const mine = async () =>
        (await call("ledger.waiting", {})).claims.find(({ id }) => id === "C-004")?.why;
      assert.equal(await mine(), undefined);
      const { evidence } = await call("ledger.claim", { id: "C-004" });
      const ref = evidence.find(({ target }) => target.ref !== undefined)?.target.ref ?? "";
      await call("ledger.source.retract", { ref, reason: "Withdrawn." });
      assert.deepEqual(await mine(), ["retracted"]);
      await call("ledger.claim.check", {
        id: "C-004",
        dimension: "semantic-support",
        outcome: "pass",
        reason: "Read again.",
      });
      assert.equal(await mine(), undefined);
    },
    { now: () => new Date() },
  ));

/** A table read from a figure of a paper, as `charts.keep` leaves it: the kept file, its record and its reference. */
function keepEstimate(projectDir: string, ref: string): string {
  const id = "R-0e571a7e";
  const bytes = "Cycles,Stress\n1000,40\n";
  const hash = contentHash(Buffer.from(bytes));
  const chart = "analysis/data/sn.chart.json";
  for (const folder of ["keptOutputs", "keptOutputRecords"] as const)
    mkdirSync(layoutPath(projectDir, folder), { recursive: true });
  writeFileSync(layoutPath(projectDir, "keptOutputs", "sn.csv"), bytes);
  const record = {
    schemaVersion: 1,
    name: "sn",
    file: "sn.csv",
    kind: "table",
    mime: "text/csv",
    bytes: bytes.length,
    hash,
    createdAt: "2026-12-01T10:00:00.000Z",
    source: { chart, figure: "Figure 5", work: "Wang and Li 2022", ref },
  };
  writeFileSync(
    layoutPath(projectDir, "keptOutputRecords", "sn.csv.artifact.json"),
    JSON.stringify(record),
  );
  writeReference(
    { fixture: { projectDir } } as Harness,
    {
      id,
      type: "table",
      created: "2026-12-07T10:00:00Z",
      origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "files" },
      title: "Stress against cycles",
      anchor: { artifact: ".kinquiria/kept-outputs/files/sn.csv", hash, chart },
    },
    `${id}.md`,
  );
  return id;
}

test("a table read from a chart marks its claim as resting on estimated data, and falls with its source", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const reference = keepEstimate(fixture.projectDir, "thesis:S-0001");
    const { id } = await call("ledger.claim.save", {
      text: "Lives fall with stress",
      evidence: [{ result: reference, relation: "supports" }],
    });
    const row = async () =>
      (await call("ledger.claims", {})).claims.find((claim) => claim.id === id);
    assert.deepEqual([(await row())?.estimated, (await row())?.retracted], [true, false]);
    const [line] = (await call("ledger.claim", { id })).evidence;
    assert.deepEqual(
      [line?.target.estimate, line?.target.from],
      [true, "Figure 5, Wang and Li 2022"],
    );
    await call("ledger.source.retract", { ref: "thesis:S-0001", reason: "Withdrawn." });
    assert.equal((await row())?.retracted, true, "as a draft");
    await call("ledger.claim.accept", { id });
    assert.deepEqual([(await row())?.estimated, (await row())?.retracted], [true, true]);
    assert.equal((await call("ledger.claim", { id })).evidence[0]?.target.retracted, true);
    assert.equal(
      (await call("ledger.claims", {})).claims.find((claim) => claim.id === "C-007")?.estimated,
      undefined,
    );
  }));

test("the agent reads the claims: which to look at again, and one whole with what stands against it", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const { evidence } = await call("ledger.claim", { id: "C-004" });
    const ref = evidence.find(({ target }) => target.ref !== undefined)?.target.ref ?? "";
    await call("ledger.source.retract", { ref, reason: "Withdrawn." });
    const port = createClaimPort({
      claims: () => call("ledger.claims", {}),
      claim: (id) => call("ledger.claim", { id }),
      waiting: () => call("ledger.waiting", {}),
    });
    const said = await port.list();
    assert.equal(said.length, 24);
    assert.match(said.find(({ id }) => id === "C-004")?.lookAgain?.[0] ?? "", /was retracted/);
    const told = await port.read("C-004");
    assert.deepEqual(told.missing, [
      "what would show that the claim is false",
      "a search for evidence against the claim",
    ]);
    await assert.rejects(port.read("C-999"));
  }));

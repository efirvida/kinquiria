import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DelegationService } from "./delegation/service.js";
import { lensBrief, loadLenses } from "./index.js";
import { LENS_DIRECTORY } from "./lenses.js";

const DIR = LENS_DIRECTORY;

describe("review lenses (#10)", () => {
  it("the packaged lenses are valid, versioned and name their check dimension", () => {
    const { lenses, problems } = loadLenses(DIR);
    assert.deepEqual(problems, []);
    assert.deepEqual(lenses.map((l) => l.id).sort(), [
      "calculation-and-code",
      "citation-integrity",
      "clarity",
      "methodological-rigour",
      "other-explanations",
      "statistical-validity",
    ]);
    for (const l of lenses) {
      assert.match(l.version, /^\d+$/);
      assert.ok(["methodological-assessment", "semantic-support"].includes(l.dimension));
      assert.ok(l.questions.length >= 4);
    }
  });

  it("an invalid lens is reported with its problems, not loaded", () => {
    const dir = mkdtempSync(join(tmpdir(), "lenses-"));
    try {
      writeFileSync(join(dir, "bad.md"), "---\nid: Bad Id\ndimension: vibes\n---\nno questions\n");
      const { lenses, problems } = loadLenses(dir);
      assert.equal(lenses.length, 0);
      assert.ok(problems.length >= 3, JSON.stringify(problems));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a lens brief names each lens with its version and lists its questions; an unknown lens is refused", () => {
    const { lenses } = loadLenses(DIR);
    const text = lensBrief(lenses, ["statistical-validity"]);
    assert.match(text, /statistical-validity@2/);
    assert.match(text, /size of the effect/);
    assert.throws(() => lensBrief(lenses, ["vibes"]), /unknown review lens/);
  });

  it("a panel with lenses gives every reviewer the same lens questions", async () => {
    const root = mkdtempSync(join(tmpdir(), "lens-panel-"));
    try {
      const calls: { brief: string }[] = [];
      let n = 0;
      const base = {
        ok: true,
        artifactIds: [],
        claimIds: [],
        derivationIds: [],
        checksRun: [],
        checksFailed: [],
      };
      const subject = { kind: "claim", id: "C-1", revision: "sha256:a" };
      const review = {
        ...base,
        judgements: [
          {
            subject,
            dimension: "methodological-assessment",
            outcome: "pass",
            reason: "r",
            limitations: [],
          },
        ],
        separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" },
      };
      const judge = {
        ...base,
        items: [
          {
            subject,
            dimension: "methodological-assessment",
            agreements: ["R1 and R2"],
            disagreements: [],
            possibleCorrelatedError: [],
            limitations: [],
          },
        ],
      };
      const runtime = {
        launch: async (r: { brief: string }) => {
          calls.push(r);
          return { runId: String(++n) };
        },
        wait: async (id: string) => ({
          status: "completed" as const,
          report: id === "3" ? judge : review,
        }),
        reply: async () => ({}),
        status: async () => ({}),
      };
      await new DelegationService(runtime as never, { ceiling: "medium", artifactDir: root }).panel(
        {
          posture: "critic",
          brief: "assess",
          subjects: [subject],
          models: ["p/a", "p/b"],
          lenses: ["methodological-rigour"],
          cwd: root,
        } as never,
      );
      const reviewers = calls.slice(0, 2);
      for (const r of reviewers) assert.match(r.brief, /methodological-rigour@1[\s\S]*confounder/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

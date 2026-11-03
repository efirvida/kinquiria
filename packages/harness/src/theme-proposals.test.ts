import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { InferenceSource } from "./keyword-inference.js";
import {
  decideThemeProposal,
  listThemeProposals,
  MAX_THEME_PROPOSALS,
  proposeThemes,
  THEME_PROPOSALS_FILE,
  type ThemeProposalInput,
} from "./theme-proposals.js";
import { currentThemes, saveTheme } from "./vocabulary-taxonomy.js";

const NOW = () => new Date("2026-10-31T10:00:00.000Z");
const MODEL = "claude-haiku-5-5";

const sources: InferenceSource[] = [
  {
    qualifiedRef: "thesis:S-1",
    title: "Debonding of scarf joints under fatigue",
    abstract: "We study cyclic loading of bonded joints and report the crack growth rate.",
    venue: "Composite Structures",
    subjects: ["Materials science"],
    keywords: ["Fatigue", "Adhesive joints"],
  },
  {
    qualifiedRef: "thesis:S-2",
    title: "Rainflow counting",
    subjects: [],
    keywords: ["Fatigue", "Rainflow"],
  },
];

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "theme-prop-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const good: ThemeProposalInput = {
  name: "Fatigue of bonded joints",
  parentThemeId: null,
  definition: "Cyclic loading of adhesive joints.",
  includes: ["fatigue", "Adhesive joints"],
  excludes: ["Rainflow"],
  rationale: "Two sources print both keywords.",
  evidence: [{ ref: "thesis:S-1", field: "abstract", quote: "cyclic loading of bonded joints" }],
};
const propose = (...proposals: ThemeProposalInput[]) =>
  proposeThemes(root, { model: MODEL, proposals }, sources, NOW);
const saveExisting = (label: string, id = "existing") =>
  saveTheme(root, {
    theme: { id, label, definition: "d", includes: [], excludes: [] },
    approvedBy: "human:test",
    ts: NOW().toISOString(),
  });
const quoted = (evidence: Record<string, string>): ThemeProposalInput => ({
  ...good,
  evidence: [{ ...good.evidence[0], ...evidence } as ThemeProposalInput["evidence"][number]],
});

describe("proposeThemes", () => {
  it("records a grounded proposal as pending, under the model, and saves no theme", async () => {
    const out = await propose(good);
    assert.deepEqual(
      out.recorded.map((r) => r.id),
      ["TP-0001"],
    );
    const [proposal] = listThemeProposals(root);
    assert.equal(proposal?.state, "pending");
    assert.equal(proposal?.origin, "agent");
    assert.equal(proposal?.model, MODEL);
    assert.deepEqual(proposal?.includes, ["fatigue", "adhesive joint"]);
    assert.deepEqual(proposal?.excludes, ["rainflow"]);
    assert.deepEqual(proposal?.evidence[0], good.evidence[0]);
    assert.equal(proposal?.parentThemeId, undefined);
    assert.deepEqual(
      currentThemes(root).filter((t) => !t.reserved),
      [],
    );
    assert.match(readFileSync(join(root, THEME_PROPOSALS_FILE), "utf8"), /"type":"proposed"/);
  });

  it("refuses an include that is not a keyword of the library (mutation: includes-must-exist)", async () => {
    const out = await propose({ ...good, includes: ["fatigue", "Quantum gravity"] });
    assert.deepEqual(out.recorded, []);
    assert.match(out.rejected[0]?.reason ?? "", /not a keyword of this library/);
    assert.deepEqual(listThemeProposals(root), []);
  });

  it("refuses an exclude that is not a keyword of the library", async () => {
    const out = await propose({ ...good, excludes: ["Quantum gravity"] });
    assert.match(out.rejected[0]?.reason ?? "", /not a keyword of this library/);
  });

  it("refuses an ungrounded quote, a wrong field and an unknown source", async () => {
    const quote = await propose(quoted({ quote: "turbulent boundary layer" }));
    assert.match(quote.rejected[0]?.reason ?? "", /the quote is not in the abstract/);
    const field = await propose(quoted({ field: "venue" }));
    assert.match(field.rejected[0]?.reason ?? "", /the quote is not in the venue/);
    const ref = await propose(quoted({ ref: "thesis:S-9" }));
    assert.match(ref.rejected[0]?.reason ?? "", /not a source of this library/);
    assert.deepEqual(listThemeProposals(root), []);
  });

  it("refuses a name an existing theme or a pending proposal has, normalised", async () => {
    await saveExisting("Wind  Loads");
    const existing = await propose({ ...good, name: "wind loads" });
    assert.match(existing.rejected[0]?.reason ?? "", /exists already/);
    assert.equal((await propose(good)).recorded.length, 1);
    const twice = await propose({ ...good, name: "FATIGUE of Bonded Joints" });
    assert.match(twice.rejected[0]?.reason ?? "", /exists already/);
    assert.equal(listThemeProposals(root).length, 1);
  });

  it("needs the parent to be an existing theme", async () => {
    const missing = await propose({ ...good, parentThemeId: "nope" });
    assert.match(missing.rejected[0]?.reason ?? "", /not a theme/);
    await saveExisting("Mechanics", "mechanics");
    assert.equal((await propose({ ...good, parentThemeId: "mechanics" })).recorded.length, 1);
    assert.equal(listThemeProposals(root)[0]?.parentThemeId, "mechanics");
    const reserved = await propose({ ...good, name: "Other one", parentThemeId: "none" });
    assert.match(reserved.rejected[0]?.reason ?? "", /not a theme/);
  });

  it("takes at most eight proposals per call", async () => {
    const nine = Array.from({ length: MAX_THEME_PROPOSALS + 1 }, (_, n) => ({
      ...good,
      name: `T${n}`,
    }));
    await assert.rejects(propose(...nine), /at most 8/);
    assert.deepEqual(listThemeProposals(root), []);
    assert.equal((await propose(...nine.slice(0, MAX_THEME_PROPOSALS))).recorded.length, 8);
  });

  it("abstains when the agent offers nothing", async () => {
    const out = await propose();
    assert.equal(out.abstained, true);
    assert.deepEqual(listThemeProposals(root), []);
  });

  it("needs a definition, a rationale, includes and evidence", async () => {
    for (const bad of [
      { definition: " " },
      { rationale: "" },
      { includes: [] },
      { evidence: [] },
    ] as Partial<ThemeProposalInput>[]) {
      const out = await propose({ ...good, ...bad });
      assert.equal(out.recorded.length, 0, JSON.stringify(bad));
    }
  });
});

describe("decideThemeProposal", () => {
  it("logs who and when, and a rejected proposal's name is not proposed again", async () => {
    await propose(good);
    decideThemeProposal(root, {
      id: "TP-0001",
      decision: "rejected",
      by: "human:ana",
      ts: "2026-10-31T11:00:00.000Z",
    });
    const [p] = listThemeProposals(root);
    assert.equal(p?.state, "rejected");
    assert.equal(p?.decidedBy, "human:ana");
    assert.equal(p?.decidedTs, "2026-10-31T11:00:00.000Z");
    const again = await propose(good);
    assert.deepEqual(again.recorded, []);
    assert.match(again.rejected[0]?.reason ?? "", /exists already/);
  });

  it("decides a proposal once, and knows only the proposals it has", async () => {
    await propose(good);
    const decide = (id: string) =>
      decideThemeProposal(root, {
        id,
        decision: "accepted",
        by: "human:ana",
        ts: NOW().toISOString(),
      });
    decide("TP-0001");
    assert.throws(() => decide("TP-0001"), /accepted already/);
    assert.throws(() => decide("TP-0009"), /no theme proposal/);
  });
});

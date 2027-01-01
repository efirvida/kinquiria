import { expect } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { standInModels } from "../../../packages/workbench-server/dist/review-test-models.js";
import type { LibraryApp, PanelModels } from "./library-app.ts";

/** The five reviewers of reviewer-panel.html. */
export const PANEL = [
  ["Fatigue of adhesives", "Damage, load spectra, life of bonded joints"],
  ["Experimental method", "Specimens, batches, controls, repetition"],
  ["Statistics of life data", "Scatter, intervals, tests that did not fail"],
  ["Numerical modelling", "Assumptions, convergence, comparison with tests"],
  ["A neighbouring field: polymers", "Questions what the others take for granted"],
] as const;
const POLYMERS = PANEL[4][0];
const MAJOR: Record<string, readonly [title: string, why: string, settles: string]> = {
  [PANEL[1][0]]: ["Batch and resin lot change together", "The gain could come from the resin and not from the geometry.", "A comparison inside one lot, or a sentence that says it cannot be separated."],
  [PANEL[2][0]]: ["The 30 % has no interval", "With 18 joints and this scatter the gain could be small.", "An interval for the ratio of the lives."],
  [PANEL[0][0]]: ["Two load blocks were left out and the text does not say so", "With them the factor is 3.4, not 2.", "Say it and give the reason, or put them back."],
  [POLYMERS]: ["The specimens may have warmed up", "At this frequency an epoxy can heat itself, which changes its life. No temperature is reported.", "A temperature record, or a test at a lower frequency."],
};
/** What the statistician adds: the same as the experimentalist, about the same words. */
const SAME = ["The resin lot of a batch is not in the model", "The resin lot is not in the model, so its effect is counted as the effect of the geometry.", "The lot as a factor of the fit."] as const;
const MINOR = ["Name the spectrum in the title or the abstract", "Give the load ratio in the caption of Figure 3", "Say how many tests ended without failure", "Use one symbol for the stress amplitude", "Cite the standard for the counting method"];
/** Words of C-004 as it is in the test ledger. */
const POINTS = "exceeds the baseline by at least 30 %";

/** How long a slow proposal of a panel takes. */
export const PROPOSAL_MS = 4000;
/** Models that answer what reviewer-panel.html draws. `slow`: who of the panel never ends reading. */
export function panelModels(slow: readonly string[] = []): PanelModels {
  let judges = 0;
  const { agent } = standInModels(POINTS, ({ part, user, signal }) => {
    const speaks = PANEL.findIndex(([name]) => user.includes(`"speciality": "${name}"`));
    const name = PANEL[speaks]?.[0] ?? "";
    if (part === "proposal") {
      const proposal = { specialities: PANEL.map(([speciality, knows]) => ({ name: speciality, knows, asks: ["What does the lot change?"], reads: [] })) };
      // "proposal" among the slow ones: the panel takes seconds to be suggested, as a model takes.
      return slow.includes("proposal") ? new Promise((done) => setTimeout(() => done(proposal), PROPOSAL_MS)) : proposal;
    }
    if (part === "report") {
      if (slow.includes(name)) return new Promise((_, stop) => signal.addEventListener("abort", () => stop(new Error("stopped"))));
      const major = MAJOR[name];
      return {
        claimed: "A stepped overlap lengthens the life of the joint by 30 % under a block spectrum.",
        design: { holds: "yes", text: "Geometry and resin lot change at the same time." },
        analysis: { holds: "yes", text: "The fit is sound and can be repeated." },
        otherExplanations: "The resin; heating during the test.",
        missing: "The temperature of the specimens.",
        needed: "Say what was left out.",
        concerns: [
          ...(major === undefined ? [] : [{ weight: "major", title: major[0], pointsAt: { kind: "passage", text: POINTS }, why: major[1], settles: major[2] }]),
          ...(name === PANEL[2][0] ? [{ weight: "major", title: SAME[0], pointsAt: { kind: "passage", text: POINTS }, why: SAME[1], settles: SAME[2] }] : []),
          { weight: "minor", title: MINOR[speaks], pointsAt: { kind: "passage", text: POINTS }, why: "It helps who reads.", settles: "A word." },
        ],
        cannotJudge: speaks === 0 ? ["Whether the gain holds for other laminates: there are no data."] : speaks === 1 ? ["The original strain records: they are not in the project."] : [],
      };
    }
    if (part === "second") {
      const toDecide = user.slice(user.indexOf("## Concerns to decide"), user.indexOf("## Your first report"));
      const concerns = [...toDecide.matchAll(/"id": "(r\d+-\d+)"[\s\S]*?"title": "([^"]+)"/g)];
      return {
        decisions: concerns.map(([, concern, title]) =>
          title === MAJOR[POLYMERS]![0] && name === POLYMERS
            ? { concern, stance: "not_resolved", reason: "No temperature was recorded." }
            : title === MAJOR[PANEL[2][0]]![0] && name === PANEL[2][0]
              ? { concern, stance: "changed_my_mind", reason: "The interval leaves out zero. I withdraw the concern." }
              : { concern, stance: "resolved", reason: "The text now says it, with both figures." },
        ),
      };
    }
    if (part === "judge") {
      const stands = judges++ % 3 === 0;
      const concern = /"id": "(r\d+-\d+)"/.exec(user.slice(user.indexOf("## Disputed")))?.[1];
      return { judgments: [{ concern, position: stands ? "concern_stands" : "cannot_be_settled", reason: stands ? "10 Hz in a thick bond line is within the range where heating was measured." : "No temperature was recorded, so neither side has evidence." }] };
    }
    return undefined;
  });
  return agent.openModels;
}

/** The models of a panel, by hand as Settings › Models would have them, and the claims that can be reviewed. */
export async function seedReviewers(app: LibraryApp): Promise<void> {
  await seedLedger(app.fixture.thesisRoot);
  const opus = { provider: "anthropic", id: "claude-opus", family: "Claude" };
  const other = { provider: "openrouter", id: "qwen3", family: "Qwen" };
  await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "anthropic", id: "claude-sonnet", family: "Claude" }, thinking: "medium" });
  for (const kind of ["reviewing", "judging"]) await app.call("routing.set", { scope: "project", kind, models: [opus, other] });
}

interface Review { readonly id: string; readonly step: string; readonly running: boolean; readonly rounds: readonly { readonly concerns: readonly { readonly id: string; readonly weight: string; readonly title: string }[]; readonly reports: readonly { readonly state: string }[] }[] }
const read = async (app: LibraryApp, id: string) => await app.call("reviews.get", { id }) as Review;
/** A review of a claim, taken to one of its steps. */
export async function seedReview(app: LibraryApp, step: "draft" | "reports" | "answers" | "finished", claim = "C-004"): Promise<string> {
  const { id } = await app.call("reviews.create", { subject: { kind: "claim", id: claim }, level: "panel" }) as Review;
  if (step === "draft") return id;
  await app.call("reviews.propose", { id });
  await app.call("reviews.start", { id });
  if (step === "reports") {
    await expect.poll(async () => (await read(app, id)).rounds[0]?.reports.filter(({ state }) => state === "done").length).toBe(2);
    return id;
  }
  await expect.poll(async () => (await read(app, id)).step).toBe("answers");
  const major = (await read(app, id)).rounds[0]!.concerns.filter(({ weight }) => weight === "major");
  const said = ["The text now says so, with both figures.", "Within lot R-4417 alone the gain is 27 % (12 joints).", "Added: 30 %, with a 95 % interval from 11 % to 52 %."];
  const answers = major.map(({ id: concern, title }, n) => {
    // The two that say the same have one answer; the statistician's comes after the interval.
    const i = title === SAME[0] ? 1 : n > 3 ? n - 1 : n;
    return { concern, text: step === "answers" && i === 0 ? "" : (said[i] ?? (step === "answers" ? "" : "Temperature was not recorded.")) };
  });
  await app.call(step === "answers" ? "reviews.answers.save" : "reviews.answers.send", { id, answers });
  if (step === "finished") await expect.poll(async () => (await read(app, id)).step).toBe("finished");
  return id;
}

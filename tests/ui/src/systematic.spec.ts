import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { decide } from "../../../packages/harness/dist/index.js";
import { expect, type Page } from "@playwright/test";
import { installWord } from "./manuscript-parity.ts";
import { openApp, test, watch } from "./library-app.ts";
import { dock, recordWorks, REVIEW_NAME, seedElsewhere, seedReview, valueCell, workRow, WORKS, worksTable } from "./systematic-parity.ts";

/** The systematic review (ADR-0019): a protocol, works decided one by one, values with their sentence, and the flow that counts them. */
const main = (page: Page) => page.getByRole("main", { name: "Systematic review" });
const rows = (page: Page) => worksTable(page).locator("tbody tr");
const show = (page: Page) => page.locator("#rv-show");
const part = (page: Page, name: string) => main(page).getByRole("group", { name: "Part" }).getByRole("button", { name, exact: true });
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
const clean = (seen: { errors: string[]; forbidden: string[]; failed: string[] }) => expect(seen).toEqual({ errors: [], forbidden: [], failed: [] });

test("a review is made from the Library, and its works are decided with the keys", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app);
  // No review yet: the side panel has no section for them.
  await expect(page.getByRole("navigation", { name: "Systematic reviews" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add to the library" }).click();
  await page.getByRole("menuitem", { name: "Systematic review…" }).click();
  await expect(main(page).getByRole("heading", { name: "New systematic review" })).toBeVisible();
  const form = main(page).getByRole("region", { name: "Protocol" });
  // A review needs its name, its question and what to search for.
  await form.getByRole("button", { name: "Start the review" }).click();
  await expect(form.getByRole("textbox", { name: "Name" })).toBeFocused();
  await form.getByRole("textbox", { name: "Name" }).fill(REVIEW_NAME);
  await form.getByRole("textbox", { name: "Question" }).fill("How well do cohesive-zone models predict fatigue life of bonded joints?");
  await form.getByRole("textbox", { name: "Another reason to include" }).fill("Studies fatigue of bonded joints");
  await form.getByRole("textbox", { name: "Another reason to include" }).press("Enter");
  await expect(form.getByText("I1")).toBeVisible();
  for (const reason of ["Not about bonded joints", "No fatigue loading"]) {
    await form.getByRole("textbox", { name: "Another reason to exclude" }).fill(reason);
    await form.getByRole("button", { name: "Add" }).nth(1).click();
  }
  await expect(form.getByText("E2")).toBeVisible();
  // What is still typed when the review starts is kept too.
  await form.getByRole("textbox", { name: "Another value to extract" }).fill("Material");
  await form.getByRole("textbox", { name: "Search words" }).fill("cohesive zone, fatigue, and bonded or adhesive");
  await expect(form.getByRole("combobox", { name: "Who decides" }).getByRole("option", { name: /^Two people decide/ })).toBeDisabled();
  expect(await serious(page)).toEqual([]);
  await form.getByRole("button", { name: "Start the review" }).click();
  await expect(page).toHaveURL(/#\/library\/systematic\/V-0001$/);
  await expect(main(page).getByRole("heading", { name: REVIEW_NAME })).toBeVisible();
  await expect(main(page).getByText("Protocol version 1")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Systematic reviews" }).getByRole("link", { name: new RegExp(REVIEW_NAME) })).toHaveAttribute("aria-current", "page");
  const review = (await app.call("systematic.get", { id: "V-0001" })) as { protocol: { criteria: { id: string }[]; fields: { name: string }[] } };
  expect(review.protocol.criteria.map((c) => c.id)).toEqual(["I1", "E1", "E2"]);
  expect(review.protocol.fields.map((f) => f.name)).toEqual(["Material"]);

  // The search of a test finds nothing (no network): its works are recorded, as a search would.
  recordWorks(app, "V-0001");
  await page.reload();
  await expect(rows(page)).toHaveCount(Object.keys(WORKS).length);
  await expect(show(page).locator("option:checked")).toHaveText(`To decide · ${Object.keys(WORKS).length}`);
  // The first work is selected and shown in the dock; the keys decide it.
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  await expect(dock(page).getByRole("heading", { name: WORKS.adler.t })).toBeVisible();
  await rows(page).first().focus();
  await page.keyboard.press("i");
  await expect(workRow(page, WORKS.adler.t)).toHaveCount(0);
  await expect(main(page).getByText("1 of 15 decided")).toBeVisible();
  // The next work is selected and has the focus, so the keys go on.
  await expect(workRow(page, WORKS.moreau.t)).toBeFocused();
  await page.keyboard.press("e");
  const reason = dock(page).locator("#rv-reason");
  await expect(reason.getByRole("combobox", { name: "Why is it excluded?" })).toBeFocused();
  await expect(reason.getByRole("combobox", { name: "Why is it excluded?" })).toHaveValue("");
  await expect(reason.getByRole("textbox", { name: "Sentence that shows it" })).toHaveValue("");
  await reason.getByRole("combobox", { name: "Why is it excluded?" }).selectOption("E2");
  // A sentence that the abstract does not have is refused, with the reason in words.
  await reason.getByRole("textbox", { name: "Sentence that shows it" }).fill("Only static tests were made.");
  await reason.getByRole("button", { name: "Exclude", exact: true }).click();
  await expect(reason.getByRole("alert")).toBeVisible();
  await expect(workRow(page, WORKS.moreau.t)).toHaveCount(1);
  await reason.getByRole("textbox", { name: "Sentence that shows it" }).fill("Fatigue was not studied.");
  expect(await serious(page)).toEqual([]);
  await reason.getByRole("button", { name: "Exclude", exact: true }).click();
  await expect(workRow(page, WORKS.moreau.t)).toHaveCount(0);
  await expect(workRow(page, WORKS.lindqvist.t)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(workRow(page, WORKS.duarte.t)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("u");
  await expect(workRow(page, WORKS.duarte.t)).toHaveCount(0);
  await expect(main(page).getByText("3 of 15 decided")).toBeVisible();
  // Each decision is where it belongs, with its reason and its sentence.
  await show(page).selectOption("exclude");
  await expect(rows(page)).toHaveCount(1);
  await expect(workRow(page, WORKS.moreau.t)).toContainText("E2");
  const because = dock(page).locator("section").filter({ hasText: "Excluded because" });
  await expect(because).toContainText("No fatigue loading");
  await expect(because).toContainText("Fatigue was not studied.");
  await show(page).selectOption("unclear");
  await expect(workRow(page, WORKS.duarte.t)).toHaveCount(1);
  await show(page).selectOption("include");
  await expect(workRow(page, WORKS.adler.t)).toHaveCount(1);
  // The side panel counts what still waits.
  await expect(page.getByRole("navigation", { name: "Systematic reviews" }).getByRole("link", { name: new RegExp(REVIEW_NAME) })).toContainText("12");
  clean(seen);
});

test("what the agent suggests is accepted or rejected, and a disagreement is settled", async ({ page, app }) => {
  const { id, keys } = await seedReview(app);
  // As a real run gives many of them: an inclusion with no sentence and no reason.
  decide(app.fixture.projectDir, id, "abstract", keys.lindqvist, { outcome: "include" }, { by: "agent", model: "claude-haiku-5-5", promptVersion: "test" }, new Date("2020-06-01T10:00:00.000Z"));
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/systematic/V-0001");
  await expect(rows(page)).toHaveCount(5);
  const suggestion = dock(page).getByRole("article", { name: "Agent suggestion" });
  await expect(suggestion).toContainText("A cohesive zone model with a damage law per cycle block");
  await suggestion.getByRole("button", { name: "Accept" }).click();
  await expect(workRow(page, WORKS.adler.t)).toHaveCount(0);
  // The next one: rejected, it stays to be decided, with nothing suggested.
  await expect(workRow(page, WORKS.moreau.t)).toHaveAttribute("aria-selected", "true");
  await expect(suggestion).toContainText("Fatigue was not studied.");
  await suggestion.getByRole("button", { name: "Reject" }).click();
  await expect(suggestion).toHaveCount(0);
  await expect(workRow(page, WORKS.moreau.t)).toHaveCount(1);
  await expect(workRow(page, WORKS.moreau.t)).not.toContainText("Suggests");
  await expect(show(page).locator("option:checked")).toHaveText("To decide · 4");
  // A suggestion without a sentence is the verdict alone; "cannot tell" suggests nothing to accept.
  await workRow(page, WORKS.lindqvist.t).click();
  await expect(suggestion.locator(".label")).toHaveText("Include");
  await expect(suggestion.locator("blockquote")).toHaveCount(0);
  await expect(suggestion.locator(".meta")).toHaveCount(0);
  await workRow(page, WORKS.brandt.t).click();
  await expect(workRow(page, WORKS.brandt.t)).toContainText("Cannot tell");
  await expect(suggestion).toHaveCount(0);

  // Two decisions that differ: the person settles, and the reason stays.
  await show(page).selectOption("conflict");
  await expect(rows(page)).toHaveCount(2);
  await expect(workRow(page, WORKS.hassan.t)).toContainText("You: include, agent: exclude");
  await expect(dock(page).getByText("Agent: exclude")).toBeVisible();
  expect(await serious(page)).toEqual([]);
  await dock(page).getByRole("textbox", { name: "Why" }).fill("The damage model stands for a cohesive law.");
  await dock(page).locator(".rv-form").getByRole("button", { name: "Include", exact: true }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(show(page).locator("option:checked")).toHaveText("Disagreements · 1");
  await show(page).selectOption("include");
  await expect(workRow(page, WORKS.hassan.t)).toHaveCount(1);
  clean(seen);
});

test("works that the search did not find are added from the library, screened, and counted apart", async ({ page, app }) => {
  const { id } = await seedReview(app);
  await seedElsewhere(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, `#/library/systematic/${id}`);
  await expect(main(page).locator("#rv-progress")).toContainText("of 15 decided");
  await main(page).getByRole("button", { name: "More for this review" }).click();
  await page.getByRole("menuitem", { name: "Add works from your library…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add works from your library" });
  await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  // What is chosen stays when another thing is searched.
  await dialog.getByRole("searchbox").fill("thick bond lines");
  await dialog.getByRole("checkbox", { name: /^Marsh 2015/ }).check();
  await dialog.getByRole("searchbox").fill("block loading");
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await expect(dialog.getByRole("checkbox", { name: /^Marsh 2015/ })).toBeChecked();
  await dialog.getByRole("checkbox", { name: /^Haverkamp 2018/ }).check();
  // The search found this one too: it is not added again.
  await dialog.getByRole("searchbox").fill("Adaptive mesh refinement");
  await expect(dialog.getByRole("checkbox")).toHaveCount(4); // two libraries have it
  await dialog.getByRole("checkbox", { checked: false }).first().check();
  await dialog.getByLabel("Where they come from").selectOption({ label: "Somebody suggested them" });
  expect(await serious(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Add 3" }).click();
  await expect(dialog).toBeHidden();
  await expect(main(page).getByRole("status").filter({ hasText: "2 works added. 1 was in the review already." })).toBeVisible();
  await expect(main(page).locator("#rv-progress")).toContainText("of 17 decided");
  await expect(workRow(page, "Crack growth in thick bond lines of wind-turbine blades")).toBeVisible();
  await part(page, "Flow").click();
  await main(page).getByRole("button", { name: "2 that somebody suggested" }).click();
  await expect(dock(page).locator(".lb-works li")).toHaveCount(2);
  await expect(dock(page).getByRole("link", { name: /^Block loading/ })).toBeVisible();
  clean(seen);
});

test("the full texts, the values, the flow, a new version of the protocol and the export", async ({ page, app }) => {
  const { id } = await seedReview(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, `#/library/systematic/${id}`);
  // The second stage: what is read in full, and what could not be.
  await page.locator("#rv-stage").selectOption("full");
  await expect(rows(page)).toHaveCount(1);
  await expect(workRow(page, WORKS.sato.t)).toContainText("Suggests exclude, E4");
  await expect(dock(page).getByRole("link", { name: "Open the text" })).toHaveAttribute("href", /reader/);
  const shown = main(page).locator("#rv-shown");
  // First they are added to the library; then their text can be looked for.
  await expect(shown).toContainText("2 are not in your library.");
  await expect(shown).not.toContainText("no full text yet");
  await shown.getByRole("link", { name: "Add them" }).click();
  await expect(shown).not.toContainText("are not in your library");
  await expect(shown).toContainText("2 of the 6 works have no full text yet.");
  await expect(main(page).getByRole("status").filter({ hasText: "2 works added to Thesis." })).toBeVisible();
  // The works whose text is missing are completed where every reference is.
  await shown.getByRole("link", { name: "Get full texts" }).click();
  const complete = page.getByRole("dialog").filter({ hasText: "Complete your libraries" });
  await expect(complete).toBeVisible();
  await expect(page).toHaveURL(/#\/library$/);
  await complete.getByRole("button", { name: "Close" }).click();
  await expect(complete).toBeHidden();
  await page.goBack();
  await expect(main(page)).toBeVisible();

  // The stage that was being read is still there on the way back from the text.
  await expect(page.locator("#rv-stage")).toHaveValue("full");
  await dock(page).getByRole("link", { name: "Open the text" }).click();
  await expect(page).toHaveURL(/#\/reader/);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(page.locator("#rv-stage")).toHaveValue("full");
  await expect(workRow(page, WORKS.sato.t)).toHaveAttribute("aria-selected", "true");

  // The values: one confirmed, one whose sentence is not on the page corrected.
  await part(page, "Extraction").click();
  await valueCell(page, "Whitfield 2021", 4).click();
  await expect(dock(page).getByText("Suggested")).toBeVisible();
  // So is the value, whose sentence is copied there.
  await dock(page).getByRole("link", { name: "Open the page" }).click();
  await expect(page).toHaveURL(/#\/reader/);
  await page.goBack();
  await expect(dock(page).getByText("Suggested")).toBeVisible();
  await dock(page).getByRole("button", { name: "Confirm" }).click();
  await expect(dock(page).getByText("Confirmed")).toBeVisible();
  await valueCell(page, "Okonkwo 2019", 2).click();
  await expect(dock(page).getByText("Quote not found")).toBeVisible();
  await dock(page).getByRole("button", { name: "Correct…" }).click();
  const change = dock(page).locator("#rv-change");
  await change.getByRole("textbox", { name: /^Value/ }).fill("0.5");
  await change.getByRole("textbox", { name: "Sentence that shows it" }).fill("The load ratio was 0.5 in every test.");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(change.getByRole("alert")).toBeVisible();
  expect(await serious(page)).toEqual([]);
  await change.getByRole("textbox", { name: "Sentence that shows it" }).fill("Fixture full text number 2 about wave propagation");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(dock(page).getByText("Written by you")).toBeVisible();
  await expect(valueCell(page, "Okonkwo 2019", 2)).toContainText("0.5");
  await expect(main(page).getByText("0 to confirm, 0 quote not found, 1 not reported")).toBeVisible();

  // The flow: every number opens its works.
  await part(page, "Flow").click();
  const flow = main(page).getByRole("region", { name: "Flow" });
  await expect(flow.getByRole("button", { name: "15 found" })).toBeVisible();
  await flow.getByRole("button", { name: "2 included" }).click();
  await expect(flow.getByRole("button", { name: "2 included" })).toHaveAttribute("aria-pressed", "true");
  await expect(dock(page).locator(".lb-works li")).toHaveCount(2);
  await expect(dock(page).getByRole("heading", { name: "2 included" })).toBeVisible();
  // A work that is in a library opens there.
  await expect(dock(page).locator(".lb-works").getByRole("link", { name: WORKS.okonkwo.t })).toBeVisible();
  await expect(flow).toContainText("not measured");
  expect(await serious(page)).toEqual([]);

  // A changed protocol is a new version, and the decisions stay with theirs.
  await part(page, "Protocol").click();
  const protocol = main(page).getByRole("region", { name: "Protocol" });
  await protocol.getByRole("button", { name: "Change…" }).click();
  await expect(protocol.getByText(/^Saving makes version 3\./)).toBeVisible();
  await protocol.getByRole("textbox", { name: "Another reason to exclude" }).fill("Only a model, no tests");
  // What an earlier version said is corrected or taken out, and a value can be a number or one of several.
  await protocol.getByRole("textbox", { name: "E1", exact: true }).fill("No fatigue loading at all");
  await protocol.getByRole("button", { name: "Remove E4" }).click();
  await protocol.getByRole("combobox", { name: "What Material is" }).selectOption({ label: "One of several" });
  await protocol.getByRole("textbox", { name: "Answers of Material" }).fill("Glass; carbon");
  expect(await serious(page)).toEqual([]);
  await protocol.getByRole("button", { name: "Save as version 3" }).click();
  await expect(main(page).getByText("Protocol version 3")).toBeVisible();
  await expect(protocol.getByText("Only a model, no tests")).toBeVisible();
  const saved = (await app.call("systematic.get", { id })) as { protocol: { criteria: { id: string; text: string }[]; fields: object[] } };
  // The id of the reason that was taken out is not given to the new one.
  expect(saved.protocol.criteria.map((one) => one.id).slice(-1)).toEqual(["E5"]);
  expect(saved.protocol.criteria.find((one) => one.id === "E1")?.text).toBe("No fatigue loading at all");
  expect(saved.protocol.fields[0]).toMatchObject({ name: "Material", kind: "choice", choices: ["Glass", "carbon"] });
  await protocol.locator("summary").filter({ hasText: "Versions" }).click();
  await expect(protocol.getByText("Version 3", { exact: true })).toBeVisible();

  // The decisions and the values leave as files of the project.
  await main(page).getByRole("button", { name: "More for this review" }).click();
  const menu = page.getByRole("menu", { name: "This review" });
  await expect(menu.getByRole("menuitem", { name: "Change the protocol…" })).toHaveCount(0); // it is the page shown
  await menu.getByRole("menuitem", { name: "Export the decisions and values as CSV" }).click();
  const told = main(page).getByRole("status").filter({ hasText: "The decisions and the values are in the project:" });
  await expect(told).toBeVisible();
  const files = ((await told.textContent()) ?? "").match(/[\w/.-]+\.csv/g) ?? [];
  expect(files.length).toBe(2);
  for (const file of files) expect(existsSync(join(app.fixture.projectDir, file))).toBe(true);
  expect(readFileSync(join(app.fixture.projectDir, files[0]!), "utf8")).toContain("exclude");

  // The flow leaves as a figure with its numbers.
  const more = async (what: string, kind: string) => {
    await main(page).getByRole("button", { name: "More for this review" }).click();
    await page.getByRole("menuitem", { name: what }).hover();
    await page.getByRole("menuitem", { name: kind }).click();
  };
  for (const [kind, name] of [["PNG", "flow-of-the-works.png"], ["Data as CSV", "flow-of-the-works.csv"]] as const) {
    const saved = page.waitForEvent("download");
    await more("Export the flow", kind);
    expect((await saved).suggestedFilename()).toBe(name);
  }

  // The report goes into the manuscript, which is opened from here with it.
  await more("Export the report", "LaTeX");
  await expect(main(page).getByRole("status").filter({ hasText: "/report/report.tex" })).toBeVisible();
  // Word needs Pandoc: the menu says it until it is here.
  await main(page).getByRole("button", { name: "More for this review" }).click();
  await page.getByRole("menuitem", { name: "Export the report" }).hover();
  await expect(page.getByRole("menuitem", { name: "Word" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await installWord(app);
  await page.reload();
  await more("Export the report", "Word");
  await expect(main(page).getByRole("status").filter({ hasText: "/report.docx" })).toBeVisible();
  await more("Export the report", "Add to a manuscript…");
  const into = page.getByRole("dialog", { name: "Add the report to a manuscript" });
  await into.getByRole("textbox").or(into.getByRole("searchbox")).fill("main");
  await into.getByRole("button", { name: "Add" }).click();
  const put = main(page).getByRole("status").filter({ hasText: "The report is a section of" });
  await expect(put).toBeVisible();
  await put.getByRole("link", { name: "Open it" }).click();
  await expect(page.locator(".monaco-editor").first()).toContainText("documentclass");
  clean(seen);
});

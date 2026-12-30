import type { Page } from "@playwright/test";
import type { Methods } from "../../../packages/workbench-server/dist/protocol.js";
import { button, openFiles } from "./files-parity.ts";
import { dock, source } from "./manuscript-parity.ts";

type View = Methods["submission.get"]["result"];
type Check = NonNullable<View["check"]>;
type Finding = Check["sections"][number]["findings"][number];
type Passage = Finding["passages"][number];

const METHODS = "sections/methods.tex";
const RESULTS = "sections/results.tex";
const at = (quote: string, path: string, line: number): Passage => ({ quote, path, line });
const finding = (kind: Finding["kind"], state: Finding["state"], values: Finding["values"] = {}, passages: Passage[] = [], more: Partial<Finding> = {}): Finding => ({
  id: `${kind}:${Object.values(values)[0] ?? ""}`,
  kind,
  state,
  values,
  passages,
  ...more,
});
const item = (number: number, kind: Finding["kind"], state: Finding["state"], text: string, passages: Passage[] = [], more: { reason?: string; found?: string } = {}) =>
  finding(kind, state, { item: text, number: `${number}`, reason: more.reason ?? "", found: more.found ?? "", by: "Eduardo Firvida" }, passages);

const RULES: View["rules"] = [
  { id: "J-1", name: "Composite Structures", source: "Guide for authors", takenOn: "2026-12-03", addedAt: "2026-12-03T10:00:00.000Z", abstractWords: 150, figures: 12, style: "elsarticle-num", sections: [{ name: "Methods" }], statements: ["Data availability"], formats: ["pdf", "eps", "tiff"] },
  { id: "J-2", name: "International Journal of Fatigue", source: "Guide for authors", takenOn: "2026-10-14", addedAt: "2026-10-14T10:00:00.000Z", sections: [], statements: [], formats: [] },
];
const LIST: View["lists"][number] = { id: "L-1", name: "Test reporting list", version: "2.1", source: "A group", takenOn: "2026-12-03", addedAt: "2026-12-03T10:00:00.000Z", doesNotCover: "simulations.", items: ["Material and its supplier"] };
const ABSTRACT = at("Across 48 coupons the mean life to failure rose…", "main.tex", 15);
const ASKED = "2026-12-20T09:00:00.000Z";

/** The findings of submission-check.js, as the server would send them. */
const SECTIONS: Check["sections"] = [
  { id: "rules", findings: [
    finding("words_over", "look", { part: "abstract", words: "184", limit: "150", over: "34" }),
    finding("section_there", "there", { name: "Methods" }),
    finding("statement_absent", "look", { name: "Data availability" }),
    finding("count_within", "there", { what: "figures", n: "7", limit: "12" }),
    finding("style_same", "there", { style: "elsarticle-num", wanted: "elsarticle-num" }),
    finding("format_unread", "unchecked", { n: "3", wanted: "pdf, eps, tiff" }),
  ] },
  { id: "list", findings: [
    item(1, "item_present", "there", "Material and its supplier", [at("E-glass fabric with an epoxy resin (lots R-4417 and R-4502).", METHODS, 8)], { found: "model" }),
    item(2, "item_partial", "look", "How the sample size was decided", [at("48 coupons were tested, 16 in each batch.", METHODS, 12)], { reason: "The number is there, the reason is not." }),
    item(3, "item_missing", "look", "How coupons were given to each batch", [], { found: "model" }),
    item(4, "item_suggested", "look", "Load ratio and frequency", [at("Tests ran at R = 0.1 and 5 Hz.", METHODS, 14)], { found: "model" }),
    item(5, "item_na", "na", "Consent of participants", [], { reason: "the study has no participants." }),
    item(6, "item_unlooked", "unchecked", "Where the data are"),
  ] },
  { id: "numbers", findings: [
    finding("sizes_differ", "look", { abstract: "48", place: "table", number: "2", other: "46" }, [ABSTRACT, at("n = 46", RESULTS, 23)], { sum: "48 − 46 = 2" }),
    finding("parts_differ", "look", { table: "3", total: "99.1", room: "0.15" }, [at("61.0 27.4 10.7", RESULTS, 31)], { sum: "61.0 + 27.4 + 10.7 = 99.1" }),
    finding("result_newer", "look", { title: "Cycles to failure by batch", newer: "Cycles to failure by batch" }, [at("\\kqfigure[width=.9\\linewidth]{R-3f9a1c72}", "main.tex", 28)]),
    finding("result_old_data", "look", { title: "Basquin fit by batch", data: "data/coupons.csv" }, [at("\\kqtable{R-6a2fd1b8}", "main.tex", 24)]),
    finding("values_same", "there", { n: "12" }),
    finding("typed_same", "there", { n: "3" }),
    finding("table_image", "unchecked", { table: "4" }, [at("\\includegraphics{table-4.png}", RESULTS, 40)]),
    finding("mean_impossible", "look", { mean: "3.27", n: "14" }, [at("The grip was rated 3.27 on a scale of 5 points (n = 14).", METHODS, 40)], { aside: { reason: "half points were allowed", by: "Eduardo Firvida", at: ASKED } }),
  ] },
  { id: "references", findings: [
    finding("retracted", "look", { key: "marin2017", title: "Porosity and crack initiation", by: "crossref", asked: ASKED, on: "2024-05-12", notice: "", decision: "" }, [at("Pores start most cracks~\\cite{marin2017}.", METHODS, 31)]),
    finding("noticed", "look", { key: "petrov2015", title: "A block spectrum for wind blades", kind: "correction", on: "2025-03-04", doi: "10.5555/notice.1" }, [at("The spectrum is that of~\\cite{petrov2015}.", METHODS, 9)]),
    finding("source_not_found", "look", { key: "lindqvist2011", title: "Block loading of lap joints" }, [at("The first tests are older~\\cite{lindqvist2011}.", "main.tex", 44)]),
    finding("retractions_none", "there", { n: "37", since: ASKED }),
    finding("retractions_unasked", "unchecked", { n: "2", noDoi: "2" }),
    finding("bib_differs", "look", { key: "haverkamp2018", field: "year", text: "2018", library: "2019" }, [at("Thick joints behave in another way~\\cite{haverkamp2018}.", "main.tex", 20)]),
    finding("bib_agrees", "there", { n: "38" }),
    finding("copies_found", "look", { n: "15", title: "Block loading of lap joints" }, [at("fatigue damage accumulates as a linear sum of the load blocks over the whole life", "main.tex", 20)]),
  ] },
  { id: "claims", findings: [
    finding("claim_unsupported", "look", { id: "C-009", text: "Fatigue life rises with the toughness of the resin.", for: "0", against: "0" }, [at("Life rises with resin toughness by \\kqvalue{C-009/gain}.", RESULTS, 8)]),
    finding("claim_against", "look", { id: "C-004", text: "Mean fatigue life is above the baseline layup by at least 30 %.", for: "3", against: "1" }, [ABSTRACT, { quote: "No difference was found below 40 MPa.", from: "Nakamura 2020, page 9" }]),
    finding("claim_unreviewed", "unchecked", { id: "C-004", text: "Mean fatigue life is above the baseline layup by at least 30 %.", for: "3", against: "1", where: "abstract" }, [ABSTRACT]),
    finding("equation_differs", "look", { label: "eq:miner", name: "sum_le_one", path: "proofs/miner.lean", why: "other" }, [at("D = \\sum_{i=1}^{k} \\frac{n_i}{N_i} \\le 1,", "main.tex", 21)]),
    finding("equations_proved", "there", { n: "1" }),
    finding("claims_supported", "there", { n: "11" }),
    finding("sentence_unlinked", "look", {}, [at("These results shows that the layup is robust.", "main.tex", 16)]),
  ] },
  { id: "review", findings: [
    finding("review_concern", "look", { title: "The effect of the new resin lot is not separated", why: "A reader cannot tell batch from lot.", settles: "the lives of batch B3 by lot.", held: "2", of: "4" }, [at("B3 was cast with resin lot R-4502.", METHODS, 9)]),
    finding("review_concern", "look", { title: "No confidence interval on the slope", why: "The slope is given without its error.", settles: "an interval at 95 %.", held: "1", of: "4" }, [at("The slope is −0.071.", RESULTS, 27)]),
    finding("review_split", "split", { title: "The title does not name the spectrum", why: "One finds “variable-amplitude” enough; one asks to name the spectrum.", settles: "the name of the spectrum in the title or in the abstract.", held: "1", of: "4" }, [at("Fatigue life of bonded composite joints under variable-amplitude loading", "main.tex", 7)]),
    finding("review_settled", "there", { n: "2" }),
  ] },
];
const STATEMENT = "The authors used Kinquiria with the model claude-sonnet (anthropic) to search the literature, to write part of the analysis code and to suggest wording in the abstract and the section “Results”. The authors decided on each suggestion, and the accepted ones are recorded.";

/** The check of the page, made today at 10:20; `change` gives the state its difference. */
function viewOf(change: (view: View & { check: Check }) => View = (view) => view): View {
  const today = new Date();
  today.setHours(10, 20, 0, 0);
  const local = (day: number, hour: number, minute: number) => new Date(Date.UTC(2026, 11, day, hour, minute)).toISOString();
  const now = today.toISOString();
  return change({
    path: "main.tex",
    rules: RULES,
    lists: [LIST],
    checks: [{ id: "K-3", at: now }, { id: "K-2", at: local(12, 16, 2) }, { id: "K-1", at: local(3, 11, 40) }],
    statement: { text: STATEMENT },
    chosenRules: "J-1",
    chosenList: "L-1",
    check: { id: "K-3", at: now, sections: SECTIONS, files: ["main.tex", METHODS, RESULTS], changed: false, rules: RULES[0], list: LIST, review: "V-1" } as Check,
  });
}

/** The server that has this check; checking again never ends, as in the state `#running`. */
async function stubCheck(page: Page, view: View): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string; params: { check?: string } };
    if (body.method === "submission.check") return;
    if (body.method !== "submission.get") return route.fallback();
    const { check } = view;
    const earlier = view.checks.find(({ id }) => id === body.params.check);
    const result = check === undefined || earlier === undefined ? view : { ...view, check: { ...check, ...earlier } };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id: body.id, ok: true, result }) });
  });
}
const section = async (page: Page, name: string) => {
  const fold = page.locator(".sc details").filter({ has: page.locator("summary b", { hasText: name }) });
  if ((await fold.getAttribute("open")) === null) await fold.locator("summary").click();
};
const pick = async (page: Page, name: string, title: string) => {
  await section(page, name);
  await page.locator(".sc-row", { hasText: title }).click();
};
const act = (page: Page, name: string) => dock(page).getByRole("button", { name, exact: true }).click();
const more = async (page: Page, ...path: string[]) => {
  await button(page, "More for this check").click();
  for (const label of path) await page.getByRole("menu").getByText(label, { exact: true }).click();
};
const missing = (page: Page) => pick(page, "Checklist", "How coupons were given to each batch: missing");
const choose = async (page: Page, rules?: string) => {
  await more(page, "Rules to check against…");
  if (rules !== undefined) await page.getByRole("radio", { name: rules }).check();
};

export interface SubmissionScreen {
  readonly screen: string;
  readonly mockup: "submission-check.html";
  readonly mockupHash: string;
  open(page: Page): Promise<void>;
}
const state = (name: string, drive: (page: Page) => Promise<void> = async () => {}, change?: Parameters<typeof viewOf>[0]): SubmissionScreen => ({
  screen: `check ${name}`,
  mockup: "submission-check.html",
  mockupHash: `#${name}`,
  open: async (page) => {
    await stubCheck(page, viewOf(change));
    await openFiles(page, "main.tex");
    await source(page).waitFor({ state: "attached" });
    await button(page, "Submit and share").click();
    await page.getByRole("menuitem", { name: "Check before submitting…" }).click();
    await page.locator(".sc h2").waitFor();
    await drive(page);
    await page.mouse.move(0, 0);
  },
});
const without = (ids: readonly string[]) => (view: View & { check: Check }): View => {
  const { rules: _rules, list: _list, review: _review, ...check } = view.check;
  const { chosenRules: _chosen, chosenList: _chosenList, ...rest } = view;
  return { ...rest, rules: [], lists: [], check: { ...check, sections: check.sections.map((one) => (ids.includes(one.id) ? { ...one, findings: [] } : one)) } };
};

/** The states of submission-check.html, by their address, and how a person reaches each one. */
export const SUBMISSION_SCREENS: readonly SubmissionScreen[] = [
  state("check"),
  ...([["list", "Checklist"], ["numbers", "Numbers"], ["references", "References"], ["claims", "Claims"], ["review", "Reviewer panel"], ["statement", "Statement on the use of AI"]] as const).map(([name, title]) => state(name, (page) => section(page, title))),
  state("confirmed", (page) => section(page, "Statement on the use of AI"), (view) => ({ ...view, statement: { text: `${STATEMENT} Eduardo Firvida reviewed the text and takes responsibility for it.`, confirmed: { by: "Eduardo Firvida", at: ASKED } } })),
  state("finding", (page) => pick(page, "Numbers", "The abstract says 48")),
  state("reference", (page) => pick(page, "References", "marin2017")),
  state("claim", (page) => pick(page, "Claims", "C-004 has a passage against it")),
  state("reviewer", (page) => pick(page, "Reviewer panel", "The title does not name")),
  state("item", (page) => pick(page, "Checklist", "Load ratio")),
  state("missing", missing),
  state("asides", async (page) => {
    await more(page, "Findings set aside");
    await pick(page, "Numbers", "A mean of 3.27");
  }),
  state("aside", async (page) => {
    await pick(page, "Numbers", "The abstract says 48");
    await act(page, "Set aside…");
  }),
  state("point", async (page) => {
    await missing(page);
    await act(page, "Point at the passage…");
    await page.getByRole("dialog").getByRole("radio").first().waitFor();
  }),
  state("not-apply", async (page) => {
    await missing(page);
    await act(page, "Does not apply…");
  }),
  state("first", undefined, ({ check: _check, chosenRules: _rules, chosenList: _list, ...view }) => ({ ...view, checks: [] })),
  state("running", async (page) => {
    await button(page, "Check again").click();
    await page.locator(".sc").getByText("checking…").first().waitFor();
  }),
  state("not-run", (page) => section(page, "Rules of the journal"), without(["rules", "list", "review"])),
  state("changed", undefined, (view) => ({ ...view, check: { ...view.check, changed: true } })),
  state("earlier", async (page) => {
    await more(page, "Earlier checks", "3 December 2026, 11:40");
    await page.getByText("This is an earlier check.").waitFor();
  }),
  state("choose", (page) => choose(page)),
  state("write", async (page) => {
    await choose(page, "Write them yourself…");
    await button(page, "Continue").click();
  }),
  state("write-list", async (page) => {
    await choose(page);
    await page.getByRole("combobox", { name: "Checklist" }).selectOption("Write it yourself…");
    await button(page, "Continue").click();
  }),
  state("misses", (page) => more(page, "What each check can miss")),
  state("menu-rules", (page) => page.locator(".sc-set button").click()),
  state("menu-more", (page) => more(page)),
  state("agent", (page) => dock(page).getByRole("tab", { name: "Agent" }).click()),
];

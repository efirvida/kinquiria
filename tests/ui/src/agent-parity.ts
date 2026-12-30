import { expect, type Page } from "@playwright/test";
import { layoutRelative } from "@kinquiria/workbench-server";
import { judge, recordRun } from "../../../packages/harness/dist/index.js";
import { keepFigure, keepTable } from "../../../packages/workbench-server/dist/kq-test-support.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
import { GROUNDED_TITLE, mainScript as groundedParityScript, seedGrounded, selectFirstStatement, turn } from "./agent-grounded.ts";
import { seedInboxParity } from "./inbox-parity.ts";
import { panelModels, seedReview, seedReviewers } from "./review-parity.ts";
import type { AgentScript, AgentScripts, LibraryApp } from "./library-app.ts";
import { remember, workFromOutside } from "./settings-parity.ts";
import { FIT_FILE, noteText, offered, PROPOSED, seedProposed, seedSuggestion, writeProjectFile } from "./suggestion-seed.ts";
import type { PlaceScreen } from "./place-parity.ts";

type Steps = AgentScript["steps"];
const script = (...steps: Steps): AgentScript => ({ version: 1, steps });
const event = (value: object) => ({ action: "event", event: value }) as Steps[number];
const said = (text: string) => event({ type: "text", text });
const used = (id: string, name: string, words: string): Steps => [
  event({ type: "tool_start", id, name, input: { query: words } }),
  event({ type: "tool_end", id, name, result: { content: [{ type: "text", text: words }] }, isError: false }),
];
const begin: Steps = [{ action: "prompt", text: "*" }, event({ type: "turn_start" })];
const end = event({ type: "turn_end" });

const NOTES = layoutRelative("notes");
const SEARCH_QUESTION = "Which fatigue models are validated for bonded joints?";
/** The search that agent.html lists: 64 works, 31 of them judged. */
const searchScript = script(
  ...begin,
  event({ type: "tool_start", id: "w", name: "subagent", input: { agent: "scout" } }),
  event({ type: "subagent_start", id: "w" }),
  event({ type: "subagent_end", id: "w", isError: false }),
  said("I found 64 works and judged 31 so far: 9 relevant, 14 not relevant, 8 unclear. The clearest case is the block-spectrum test of Haverkamp et al. 2018.\n{{not read: Haverkamp et al. 2018. Only its title and abstract were seen.}}"),
  end,
);
const looked: Steps = [
  ...used("t1", "library_retrieve", "Searched the library for a fatigue limit of glass laminates: nothing."),
  ...used("t2", "ledger_claims", "Searched the claims: nothing."),
];
const FIT = "Basquin S–N fit";
const LIMIT = "Fatigue limit, GFRP laminate";
const analysisScript = script(
  ...begin,
  ...used("t1", "workspace_search", "Searched notes and highlights for “Basquin”: 4 found."),
  ...used("t2", "library_retrieve", "Searched the thesis library: 3 passages. The best is Okonkwo et al. 2019, page 7."),
  ...used("t3", "claim_read", "Read claim C-004 and its checks."),
  said("The fit follows Basquin's relation as given in Okonkwo et al. 2019, §4.1, eq. (7), the source behind C-004.\n\nFrom Table 3, page 7: `σ′f = 548 MPa` · `b = −0.092` · load ratio `R = 0.1`\n{{not found: the fatigue limit of this laminate. I will not assume one.}}"),
  ...used("t4", "script_write", "Wrote analysis/sn_fit.py, 11 lines."),
  ...offered("P-fit"),
  end,
);
const WHAT_CHANGED = "I kept the table of the fit twice. What changed, and what rests on it?";
/** The conversation of the fit, and a later question whose answer names a claim and what was kept. */
const resultsScript = script(
  ...analysisScript.steps.filter((step) => !JSON.stringify(step).includes("P-fit")),
  ...begin,
  ...used("k1", "kept_results", "Read the kept table “Fit of the S–N curve”."),
  ...used("k2", "ledger_claims", "Read claim C-004 and its checks."),
  said("Two values moved, and the number of coupons did not:\n\n[[R-0000f171 -> R-0000f172]]\n\nOne claim rests on it. C-004 still names the older table, so its result has to be checked again:\n\n[[C-004]]\n\nThe curve you kept with the newer table:\n\n[[R-0000f173]]"),
  end,
);
function seedResults(app: LibraryApp): void {
  const h = { fixture: app.fixture } as never;
  const title = "Fit of the S–N curve";
  const csv = (strength: number, slope: string) => `Parameter,Value,Coupons\nσ′f (MPa),${strength},48\nb,${slope},48\nR²,0.94,48\n`;
  keepTable(h, { id: "R-0000f171", file: "fit-1.csv", title, csv: csv(548, "-0.092"), createdAt: "2026-10-12T10:00:00.000Z" });
  keepTable(h, { id: "R-0000f172", file: "fit-2.csv", title, csv: csv(541, "-0.090"), createdAt: "2026-10-24T10:00:00.000Z" });
  keepFigure(h, { id: "R-0000f173", file: "sn.png", title: "S–N curve of the coupons", createdAt: "2026-10-24T10:00:00.000Z" });
}
const LIMIT_NOTE = "No source reports the fatigue limit of the GFRP laminate";
const QC = `import pandas as pd

coupons = pd.read_csv("coupons.csv")
cycles = coupons["cycles"]
stress = coupons["stress_max_mpa"].to_numpy()
runout = cycles >= 1e7
print(runout.sum())
print(cycles.max())
`;
const asks = (request: object, answer: string | boolean): AgentScript =>
  script(
    ...begin,
    ...looked,
    event({ type: "tool_start", id: "w", name: "subagent", input: { agent: "scout" } }),
    event({ type: "subagent_start", id: "w" }),
    event({ type: "subagent_step", id: "w", tool: "discovery_search", input: { providers: ["openalex"] }, isError: false }),
    said("Two works give a value and neither is in your library.\n{{web: OpenAlex}}\n\nValues for glass laminates are often quoted between 20 and 30 % of the static strength.\n{{own knowledge}}"),
    { action: "dialog", request, answer } as Steps[number],
    end,
  );
const questionScript = asks({ kind: "select", title: "Which load ratio should count?", options: ["Only R = 0.1", "Any ratio, and say which"] }, "Only R = 0.1");
/** What the conversation ends with, offered to accept or reject. */
const offers = (id: string): AgentScript => script(...begin, ...looked, said("Two works give a value and neither is in your library."), ...offered(id), end);
const commandScript = asks(
  {
    kind: "confirm",
    title: "Reach data.mendeley.com?",
    message: "The command it wants to run needs it.",
    permission: { kind: "site", site: "data.mendeley.com" },
  },
  true,
);
const connectorScript = asks(
  {
    kind: "confirm",
    title: "Use find_material of Materials?",
    message: "This is sent to it.",
    permission: { kind: "connector", connector: "materials-1", name: "Materials", tool: "find_material", sent: '{\n  "name": "E-glass / epoxy, 0/90"\n}' },
  },
  true,
);
const runScript = asks(
  {
    kind: "confirm",
    title: "Grant this sandboxed command?",
    message: "python analysis/sn_fit.py --compare table3.csv",
    permission: { kind: "command", command: "python analysis/sn_fit.py --compare table3.csv", seconds: 600, reads: ["table3.csv"], writes: [], sites: [] },
  },
  true,
);

const againScript = asks(
  { kind: "confirm", title: "Run the analyses again?", message: "", permission: { kind: "analyses", analyses: ["clean_coupons.py", "fit_sn.py"] } },
  true,
);

const PACKAGES = { environment: { name: "fatigue-fe", lock: "1afcf942", bytes: 180_000_000 } };
const jobScript = (more: object = {}) => asks(
  {
    kind: "confirm",
    title: "Send analysis/sn_fit.py to hpc.example.org?",
    message: "",
    permission: {
      kind: "job",
      computer: "hpc.example.org",
      path: "analysis/sn_fit.py",
      queue: "cpu",
      maxSeconds: 7200,
      cores: 4,
      memoryGb: 16,
      gpus: 0,
      before: "module load python/3.12",
      runsOn: "queues",
      holder: "",
      files: [
        { path: "analysis/sn_fit.py", bytes: 4000 },
        { path: "data/table3.csv", bytes: 44_000 },
      ],
      code: "import numpy as np\nprint(np.log10(4.1e5))",
      ...more,
    },
  },
  true,
);

const thereScript = asks(
  {
    kind: "confirm",
    title: "Run this on campus-cluster?",
    message: "",
    permission: {
      kind: "line",
      computer: "campus-cluster",
      folder: "/home/blades/scarf-joint",
      path: "scripts/mesh_levels.slurm",
      line: "LEVEL=1 sbatch scripts/mesh_levels.slurm",
      modules: ["openmpi/4.1.4", "python/3.12"],
      code: '#!/bin/bash\n#SBATCH --partition=cpu\n#SBATCH --time=00:20:00\nsrun ./solve --case case --level "$LEVEL"\n',
    },
  },
  true,
);
const copyScript = asks(
  {
    kind: "confirm",
    title: "Copy logs to the project?",
    message: "",
    permission: { kind: "copy", computer: "campus-cluster", path: "logs", to: "data/scarf-joint/logs", files: 14, bytes: 48_000_000 },
  },
  true,
);

const sendScript = asks(
  {
    kind: "confirm",
    title: "Copy analysis/peel.py to campus-cluster?",
    message: "",
    permission: { kind: "copy", computer: "campus-cluster", path: "analysis/peel.py", to: "/home/blades/scarf-joint/scripts/peel.py", files: 1, bytes: 2_000, there: true },
  },
  true,
);

/** What agent.html draws in "What it remembers". */
const REMEMBERED = ["Fits use R = 0.1 unless the question says otherwise.", "Aborted tests (0 cycles) are left out of every fit."];

/** A search started from Discover, with what it found and what the agent judged of it. */
export async function seedSearch(app: LibraryApp): Promise<string> {
  const { sessionId } = (await app.call("discover.ask", { question: SEARCH_QUESTION })) as { sessionId: string };
  const parsed = ingestProviderJson(
    JSON.stringify({ results: Array.from({ length: 64 }, (_, i) => ({ id: `https://openalex.org/W${i + 1}`, doi: `https://doi.org/10.5555/session.${i}`, title: `Paper ${i}`, authorships: [] })) }),
    { provider: "openalex" },
  );
  const works = parsed.entries.map((entry) => ({ ...entry.fields, provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }));
  const run = recordRun(app.fixture.projectDir, { ts: new Date().toISOString(), origin: "agent", sessionId, queries: [0, 1, 2].map(() => ({ query: "fatigue", providers: ["openalex"], coverage: [], works })) } as never);
  for (const key of run.keys.slice(0, 31)) judge(app.fixture.projectDir, key, { by: "agent", verdict: "unclear", ts: new Date().toISOString() } as never);
  return sessionId;
}
async function ask(app: LibraryApp, text: string): Promise<void> {
  const { sessionId } = (await app.call("agent.session.create", { kind: "research" })) as { sessionId: string };
  await app.call("agent.prompt", { sessionId, text });
}
const row = (page: Page, title: string) => page.getByRole("complementary", { name: "Agent side panel" }).getByRole("option").filter({ hasText: title }).click();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const model = (page: Page) => page.getByTitle("Model, and how long it thinks", { exact: true }).filter({ visible: true }).click();

interface State {
  /** The session the mockup shows, by its title; none for a page without one. */
  readonly session?: string;
  /** The session that comes last, with its script. */
  readonly last?: readonly [string, AgentScript];
  /** Another answer of the analysis session. */
  readonly fit?: AgentScript;
  readonly empty?: boolean;
  /** Another session works meanwhile, and documents wait to be reviewed. */
  readonly busy?: boolean;
  readonly hash?: string;
  /** Another grounded answer than the one with its citations. */
  readonly answer?: AgentScript;
  drive?(page: Page, app: LibraryApp): Promise<void>;
  mock?(mockup: Page): Promise<void>;
}
const pressed = (hash: string, press: (page: Page) => Promise<void>, rest: State): State => ({ ...rest, hash, drive: press, mock: press });
const research: State = { session: LIMIT, last: [LIMIT, questionScript] };
const grounded: State = { session: GROUNDED_TITLE };
const unsourced = script(...turn({ search: false, text: "For glass/epoxy the Basquin exponent is usually between −0.07 and −0.12." }));
const STATES: Record<string, State> = {
  "": { session: FIT, hash: "" },
  note: { session: FIT, fit: offers("P-note") },
  results: {
    session: FIT,
    fit: resultsScript,
    async drive(page) {
      await page.getByRole("textbox", { name: "Message the agent" }).fill(WHAT_CHANGED);
      await press(page, "Send message");
      await expect(page.getByRole("region", { name: "Figure, S–N curve of the coupons" }).getByRole("img", { name: "S–N curve of the coupons" })).toBeVisible();
    },
  },
  change: { session: LIMIT, last: [LIMIT, offers("P-change")], hash: "#change" },
  works: { session: LIMIT, last: [LIMIT, offers(PROPOSED)], hash: "#import" },
  question: research,
  command: { session: LIMIT, last: [LIMIT, commandScript], hash: "#permission" },
  connector: { session: LIMIT, last: [LIMIT, connectorScript], hash: "#connector" },
  run: { session: FIT, fit: runScript, hash: "#command" },
  again: { session: FIT, fit: againScript, hash: "#again" },
  job: { session: FIT, fit: jobScript(PACKAGES), hash: "#job" },
  "job-ssh": { session: FIT, fit: jobScript({ computer: "lab-tower", queue: "no-queue", cores: 16, memoryGb: 251, gpus: 2 }), hash: "#job=ssh" },
  "job-colab": { session: FIT, fit: jobScript({ computer: "Google Colab", queue: "T4", cores: 2, memoryGb: 12, gpus: 1 }), hash: "#job=colab" },
  "job-new": { session: FIT, fit: jobScript({ ...PACKAGES, fresh: true }), hash: "#job=new" },
  there: { session: FIT, fit: thereScript, hash: "#there" },
  copy: { session: FIT, fit: copyScript, hash: "#copy" },
  send: { session: FIT, fit: sendScript, hash: "#send" },
  literature: { session: SEARCH_QUESTION },
  repeat: { session: SEARCH_QUESTION, drive: (page) => press(page, "Search again") },
  grounded,
  meaning: { ...grounded, drive: (page) => expect(page.getByRole("button", { name: "Download the search model…" })).toBeVisible() },
  unsourced: { ...grounded, answer: unsourced },
  retracted: {
    ...grounded,
    async drive(page, app) {
      await app.call("ledger.source.retract", { ref: "thesis:S-0001", reason: "The journal withdrew it." });
      await expect(page.getByRole("region", { name: "Sources cited in this answer" }).getByText("Retracted")).toBeVisible();
    },
  },
  "make-note": {
    ...grounded,
    async drive(page, app) {
      // A word of the vocabulary that the cited passage says is suggested; the other tag is the person's.
      await app.call("keywords.manual.create", { label: "basquin", libraryId: "thesis" });
      await app.call("keywords.selection.add", { items: [{ libraryId: "thesis", kind: "keyword", id: "basquin" }] });
      await selectFirstStatement(page);
      await press(page, "Make a note");
      const note = page.getByRole("group", { name: "Make a note", exact: true });
      const tags = note.getByRole("combobox", { name: "Tags" });
      await tags.fill("fatigue");
      await tags.press("Enter");
      await expect(note.getByRole("button", { name: "Add tag basquin" })).toBeVisible();
      await note.getByRole("textbox", { name: "Title" }).focus();
    },
  },
  edit: { session: FIT, async drive(page) {
    await press(page, "Write this message again");
    await expect(page.getByRole("textbox", { name: "Write the message again" })).toBeFocused();
  } },
  apart: { session: FIT, async drive(page) {
    await press(page, "Write this message again");
    await press(page.locator(".msg-user") as never, "Send message");
    await expect(page.getByText("From here it goes on apart from")).toBeVisible();
    await expect(page.getByRole("button", { name: "Write this message again" })).toBeEnabled();
  } },
  mention: { ...grounded, drive: (page) => page.getByRole("textbox", { name: "Ask your sources" }).pressSequentially("@") },
  "about-grounded": pressed("#grounded", (page) => page.getByRole("button", { name: "About this session" }).filter({ visible: true }).click(), grounded),
  "about-literature": pressed("#literature", (page) => page.getByRole("button", { name: "About this session" }).filter({ visible: true }).click(), { session: SEARCH_QUESTION }),
  "about-forgetful": pressed("#literature=forgetful", (page) => page.getByRole("button", { name: "About this session" }).filter({ visible: true }).click(), { session: SEARCH_QUESTION }),
  "menu-kinds": pressed("#grounded", (page) => press(page, "Choose the kind of session"), grounded),
  "menu-options": pressed("#grounded", (page) => press(page, "Session options"), grounded),
  "menu-model": pressed("#grounded", model, grounded),
  // The list of what waits and what runs (notify.js), the same on every page.
  "for-you": pressed("#permission", (page) => page.getByRole("button", { name: /^For you/ }).click(), { session: LIMIT, last: [LIMIT, commandScript], busy: true }),
  attached: {
    session: FIT,
    async drive(page) {
      await press(page, "Attach a file");
      await page.getByRole("menuitem", { name: "A file of this project…" }).click();
      const dialog = page.getByRole("dialog", { name: "Attach a file" });
      await dialog.getByRole("searchbox").fill("table3");
      await expect(dialog.getByRole("radio")).toHaveCount(1);
      await dialog.getByRole("button", { name: "Attach", exact: true }).click();
      await page.getByLabel("A file from this computer", { exact: true }).setInputFiles({ name: "coupons.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from([0x50, 0x4b, 0, 0xff]) });
      await expect(page.getByRole("button", { name: "Take out coupons.xlsx" })).toBeVisible();
    },
  },
  // Another program works with the project: what it did, and no box to write to it.
  outside: { session: "Claude Code" },
  start: { drive: (page) => press(page, "New session") },
  empty: { empty: true },
};

/** The conversations of the side panel, one of each kind. */
export async function seedSessions(app: LibraryApp): Promise<void> {
  await seedSearch(app);
  await ask(app, FIT);
  await seedGrounded(app);
}
export const sessionScripts = (): AgentScripts => ({ each: [searchScript, analysisScript, groundedParityScript] });

/** agent.html: a session of each kind at rest, and every state the application reaches. */
export const AGENT_SCREENS: readonly PlaceScreen[] = Object.entries(STATES).map(([name, state]) => ({
  screen: name === "" ? "agent" : `agent ${name}`,
  page: "agent",
  mockup: "agent.html",
  mockupHash: state.hash ?? `#${name}`,
  route: "#/agent",
  script: { each: [searchScript, state.fit ?? analysisScript, state.answer ?? groundedParityScript, state.last?.[1] ?? analysisScript, "works on", "ends soon"], openModels: panelModels() },
  async seed(app) {
    await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "anthropic", id: "claude-sonnet", family: "claude" }, thinking: "medium" });
    // agent.html draws the models of one provider.
    for (const id of ["openrouter", "ollama"]) await app.call("providers.disconnect", { id });
    if (state.empty === true) return;
    await seedReviewers(app);
    await seedReview(app, "finished", "C-011");
    await seedReview(app, "answers");
    if (name === "results") seedResults(app);
    if (name === "works") seedProposed(app);
    seedSuggestion(app, "P-fit", "analysis/sn_fit.py", { type: "create", content: FIT_FILE }, "The fit above.");
    seedSuggestion(app, "P-note", `${NOTES}/no-source-reports-the-fatigue-limit.md`, { type: "create", content: noteText(LIMIT_NOTE, "Found while writing `analysis/sn_fit.py`: 49 sources searched, none gives a value at 10⁷ cycles.", ["fatigue", "gfrp"]) });
    seedSuggestion(app, "P-change", "analysis/qc.py", { type: "replace", quote: "1e7", prefix: ">= ", suffix: "", replacement: "5e6" }, "Counts run-outs from 5 × 10⁶ cycles, as ASTM E739 does.", QC);
    if (name === "attached") writeProjectFile(app, "data/table3.csv", "stress,cycles\n");
    remember(app, REMEMBERED);
    app.memory.missing = name === "about-forgetful";
    await seedSessions(app);
    if (name === "outside") await workFromOutside(app, ["ledger_claims", "library_sources"]);
    if (state.last !== undefined) await ask(app, state.last[0]);
    if (state.busy === true) {
      await seedInboxParity(app);
      await ask(app, "Fatigue of glass laminates");
    }
  },
  async open(page, app) {
    if (state.empty === true) await expect(page.getByText("Your conversations with the agent are listed here.")).toBeVisible();
    if (state.session !== undefined) {
      await row(page, state.session);
      await expect(page.getByRole("heading", { level: 1, name: state.session, exact: true })).toBeVisible();
    }
    if (state.last !== undefined) await expect(page.getByRole("group", { name: /load ratio|mendeley|find_material/ }).or(page.getByRole("region", { name: /fatigue limit of|qc\.py|to your library/ }))).toBeVisible();
    if (state.busy === true) {
      await ask(app, "Units of the coupons");
      const last = page.getByRole("option").filter({ hasText: "Units of the coupons" });
      await expect(last).toContainText("Working");
      await expect(last).not.toContainText("Working");
    }
    await state.drive?.(page, app);
  },
  ...(state.mock === undefined ? {} : { mock: state.mock }),
}));

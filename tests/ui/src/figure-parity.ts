import { rmSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { withModel } from "./chart-parity.ts";
import { ALT, CAPTION, chooseJournal, CURVE, FIGURE_PATH, JOURNAL_SIZES, keepCurve, PHOTO_PATH, photo, put, writeFigure } from "./figure-fixture.ts";
import { button, openFiles } from "./files-parity.ts";
import type { LibraryApp } from "./library-app.ts";

/** The states of figure-panels.html that the application reaches, and how a person reaches each of them (ADR-0088). */
interface FigureScreen {
  readonly screen: string;
  readonly mockup: "figure-panels.html";
  readonly mockupHash: string;
  /** The server has its own agent, and not one that replays a script: whether a model can be asked is what is shown. */
  readonly offline?: true;
  prepare(page: Page, app: LibraryApp): Promise<void>;
  open(page: Page, app: LibraryApp): Promise<void>;
}
type Seed = (app: LibraryApp) => Promise<void> | void;
const step = (page: Page, name: string) => page.getByRole("group", { name: "Steps" }).getByRole("button", { name, exact: true }).click();
const state = (hash: string, act: FigureScreen["open"] = async () => {}, seed: Seed = (app) => writeFigure(app)): FigureScreen => ({
  screen: `files figure ${hash}`,
  mockup: "figure-panels.html",
  mockupHash: `#${hash}`,
  prepare: async (_page, app) => seed(app),
  open: async (page, app) => {
    await openFiles(page, FIGURE_PATH);
    await button(page, "Undo").waitFor();
    await act(page, app);
    await page.mouse.move(0, 0);
  },
});
const panel = (name: string) => (page: Page) => page.getByRole("group", { name: /^Figure of/ }).getByRole("button", { name: new RegExp(`^Panel ${name},`) }).click();
const pick = async (page: Page) => {
  await button(page, "Add a panel to row 1").click();
  await page.getByRole("dialog").getByRole("radio").first().waitFor();
};
/** The step of the sizes, with a journal that says them. */
const measured = async (page: Page) => {
  await step(page, "Sizes");
  await page.getByText("Composite Structures, for main.tex").waitFor();
  await page.getByText(/^Text inside panel a/).waitFor();
};
const journal = (change: Record<string, unknown> = {}, more: Parameters<typeof writeFigure>[2] = {}): Seed => async (app) => {
  await writeFigure(app, change, more);
  await chooseJournal(app);
};
const caption = async (page: Page) => {
  await step(page, "Caption");
  await page.getByLabel("Caption", { exact: true }).waitFor();
};
const recorded: Seed = async (app) => {
  await writeFigure(app);
  keepCurve(app);
};
const make = async (page: Page) => {
  await step(page, "Picture");
  await button(page, "Make the picture").click();
  await button(page, "Open the picture").waitFor({ timeout: 60_000 });
};

export const FIGURE_SCREENS: readonly FigureScreen[] = [
  state("panels"),
  state("empty", undefined, (app) => writeFigure(app, { rows: [] })),
  state("changed", panel("b"), async (app) => {
    await writeFigure(app);
    put(app, PHOTO_PATH, await photo(1000));
  }),
  state("missing", panel("b"), async (app) => {
    await writeFigure(app);
    rmSync(join(app.fixture.projectDir, PHOTO_PATH));
  }),
  state("left-out", (page) => page.getByText("Some of this drawing cannot be printed").waitFor(), (app) => writeFigure(app, {}, { curve: CURVE.replace("</svg>", "<foreignObject width=\"9\" height=\"9\"/></svg>") })),
  state("choose", pick),
  state("without-colour", (page) => button(page, "Without colour").click()),
  state("red-green", (page) => button(page, "Red-green colour blindness").click()),
  state("sizes", measured, journal()),
  state("below", measured, journal({ width: 150 }, { dots: 600 })),
  state("no-rules", (page) => step(page, "Sizes").then(() => button(page, "Choose a journal…").waitFor())),
  state("no-manuscript", (page) => step(page, "Sizes").then(() => page.getByText("This project has no manuscript yet.").waitFor()), async (app) => {
    await writeFigure(app);
    const { files } = (await app.call("manuscript.list", {})) as { files: { path: string }[] };
    for (const { path } of files) rmSync(join(app.fixture.projectDir, path));
  }),
  state("not-measured", measured, async (app) => {
    await journal()(app);
    rmSync(join(app.fixture.projectDir, PHOTO_PATH));
  }),
  state("typed", (page) => step(page, "Sizes"), (app) => writeFigure(app, { sizes: JOURNAL_SIZES })),
  withModel(state("caption", caption, recorded)),
  state("proposed", (page) => step(page, "Caption"), async (app) => {
    await writeFigure(app, { caption: "", alt: "", proposed: { caption: CAPTION, alt: ALT, by: "claude-haiku-5-5", leftOut: 1 } });
  }),
  { ...state("no-model", caption, recorded), offline: true },
  withModel(state("no-runs", caption)),
  state("picture", (page) => step(page, "Picture")),
  state("saved", make),
  state("changed-by-hand", async (page, app) => {
    await make(page);
    put(app, FIGURE_PATH.replace(".kqfigure", ".svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
    await step(page, "Caption");
    await page.getByLabel("Alternative text").fill("Two panels.");
    await step(page, "Picture");
    await button(page, "Make the picture").click();
    await button(page, "Write it over the changed picture").waitFor({ timeout: 60_000 });
  }),
];

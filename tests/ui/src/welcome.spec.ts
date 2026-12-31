import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as baseExpect, type ElectronApplication, type Page, test } from "@playwright/test";
import { type FakeMode, type FakeRelease, serveFakeLtexRelease, serveFakePixiRelease } from "../../../packages/workbench-server/src/managed-tool-fake.ts";
import { serveFakeRelease } from "../../../packages/workbench-server/src/tectonic-fake.ts";
import { root } from "./fixtures.ts";
import { captureWindow, chooseNativeFolder, launchStartup, linkIsolation, startupPage } from "./startup-electron.ts";

// welcome.html in the real Electron window, with the real servers. Every download comes from a stand-in on 127.0.0.1.
const expect = baseExpect.configure({ timeout: 30_000 });
const MODEL = "onnx-community/embeddinggemma-300m-ONNX";
const NEEDED = ["Notebooks and scripts", "PDF of your manuscripts"];

interface Computer { dir: string; bin: string; global: string; home: string }

/** A program on the PATH that prints one line for `--version`. */
async function program(dir: string, name: string, text: string) {
  await writeFile(join(dir, name), `#!/bin/sh\necho "${text}"\n`);
  await chmod(join(dir, name), 0o755);
}
/** With it Isolation is ready, as on most computers. */
const isolation = ({ bin }: Computer) => linkIsolation(bin);
async function provider({ global }: Computer) {
  await writeFile(join(global, "providers.json"), JSON.stringify({ ollama: { id: "ollama", authMethod: "local", baseUrl: "http://127.0.0.1:11434", connected: true, models: [] } }));
}
async function model({ global }: Computer) {
  const folder = join(global, "models", "embeddings", MODEL);
  await mkdir(join(folder, "onnx"), { recursive: true });
  await writeFile(join(folder, "config.json"), "{}");
  for (const file of ["model_q4.onnx", "model_q4.onnx_data"]) await writeFile(join(folder, "onnx", file), "x");
}
async function recents({ home, global }: Computer, now = new Date()) {
  const day = (back: number) => { const at = new Date(now); at.setDate(at.getDate() - back); return at.toISOString(); };
  const holds = (references: number, manuscripts: number, notebooks: number) => ({ references, manuscripts, notebooks });
  const recent = [
    { name: "Blade fatigue study", path: join(home, "research/blade-fatigue-study"), openedAt: day(0), holds: holds(214, 3, 2) },
    { name: "Sepsis biomarkers review", path: join(home, "research/sepsis-biomarkers"), openedAt: day(1), holds: holds(86, 1, 0) },
    { name: "Sulfide electrolytes", path: join(home, "research/sulfide-electrolytes"), openedAt: day(2), holds: holds(41, 0, 2) },
    { name: "SST trend analysis", path: join(home, "work/sst-trend"), openedAt: day(9), holds: holds(12, 0, 1) },
    { name: "Cash transfers meta-analysis", path: join(home, "work/cash-transfers") },
  ];
  await writeFile(join(global, "projects.json"), JSON.stringify({ version: 1, recent, last: { name: recent[0]!.name, path: recent[0]!.path } }));
}

/** Welcome on a computer made to have, or lack, each thing. */
async function welcome(
  theme: string,
  setup: (computer: Computer) => Promise<void>,
  run: (page: Page, app: ElectronApplication, computer: Computer, shot: (name: string) => Promise<void>) => Promise<void>,
  releases: FakeRelease[] = [],
  guide = false,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-welcome-"));
  const computer = { dir, bin: join(dir, "bin"), global: join(dir, "global"), home: join(dir, "home") };
  for (const folder of [computer.bin, computer.global, computer.home]) await mkdir(folder, { recursive: true });
  await setup(computer);
  const app = await launchStartup(dir, join(computer.global, "libraries.json"), undefined, Object.assign({ PATH: computer.bin }, ...releases.map((release) => release.env)), guide);
  const output = join(root, "tests/ui/test-results/welcome");
  await mkdir(output, { recursive: true });
  try {
    const page = await startupPage(app, theme);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await run(page, app, computer, async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await captureWindow(app, join(output, `${name}-app-${theme}.png`));
    });
  } finally {
    await app.close();
    for (const release of releases) await release.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const ready = (page: Page) => page.getByRole("region", { name: "Getting ready" });
const line = (page: Page, title: string) => ready(page).getByRole("listitem").filter({ has: page.getByText(title, { exact: true }) });
/** The things in view, without what is folded. */
const inView = (page: Page) => page.locator("#missing > li .row-title");

test("the window never scrolls, and Welcome fits at 1280x720 and 960x700: the first run, and five recent projects", { tag: "@real" }, async ({}, info) => {
  const fits = async (page: Page, app: ElectronApplication, shot: (name: string) => Promise<void>, name: string) => {
    await expect(page.locator("#setup-note")).not.toHaveText("Looking at this computer…");
    for (const [width, height] of [[1440, 900], [1280, 720], [960, 700]] as const) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size[0]!, size[1]!), [width, height]);
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
      const over = await page.evaluate(() => {
        const of = (el: Element) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
        return { document: of(document.scrollingElement!), app: of(document.querySelector(".app")!), welcome: of(document.querySelector("main.welcome")!) };
      });
      expect(over, `${name} at ${width}x${height}`).toEqual({ document: [0, 0], app: [0, 0], welcome: [0, 0] });
      await shot(`${name}-${width}x${height}`);
    }
  };
  await welcome(info.project.name, isolation, (page, app, _computer, shot) => fits(page, app, shot, "first"));
  await welcome(info.project.name, async (computer) => {
    // One needed thing is still missing.
    await recents(computer); await isolation(computer); await provider(computer); await program(computer.bin, "latexmk", "Latexmk, John Collins, version 4.86");
  }, (page, app, _computer, shot) => fits(page, app, shot, "recents"));
  await welcome(info.project.name, async (computer) => {
    await recents(computer); await provider(computer); await isolation(computer);
    await program(computer.bin, "pixi", "pixi 0.99.1"); await program(computer.bin, "latexmk", "Latexmk, John Collins, version 4.86");
  }, (page, app, _computer, shot) => fits(page, app, shot, "returning"));
  // The two longest: five projects while the agent, pixi and LaTeX are missing, and a first run that cannot isolate either.
  await welcome(info.project.name, async (computer) => { await recents(computer); await isolation(computer); }, async (page, app, _computer, shot) => {
    await expect(inView(page)).toHaveText(["The agent", ...NEEDED]);
    await fits(page, app, shot, "recents-missing");
  });
  await welcome(info.project.name, async () => {}, async (page, app, _computer, shot) => {
    await expect(inView(page)).toHaveText(["The agent", "Isolation", ...NEEDED]);
    await fits(page, app, shot, "first-no-isolation");
  });
});

test("on an empty computer the needed things are in view, the optional ones are folded, and nothing is fetched", { tag: "@real" }, async ({}, info) => {
  await welcome(info.project.name, async () => {}, async (page, _app, { global }, shot) => {
    await expect(inView(page)).toHaveText(["The agent", "Isolation", ...NEEDED]);
    await expect(line(page, "Isolation")).toContainText("so the agent does not run them. Everything else works.");
    await expect(page.locator("#setup-note")).toHaveText("Set up what you need, now or later. You can already open a project.");
    await expect(page.getByRole("region", { name: "Recent projects" })).toHaveCount(0);
    await shot("first");
    await page.locator("#later > summary").click();
    await expect(page.locator("#later .row-title")).toHaveText(["Grammar and spelling", "Search by meaning", "Memory of the agent"]);
    // The question names the thing, where it comes from and how big it is; "Not now" fetches nothing.
    const ask = line(page, "PDF of your manuscripts").getByRole("button", { name: "Download Tectonic…" });
    await ask.click();
    const question = page.getByRole("dialog", { name: "Download Tectonic?" });
    await expect(question.locator(".ask-facts")).toContainText("github.com");
    await expect(question.getByRole("button", { name: "Download", exact: true })).toBeFocused();
    await shot("question");
    await question.getByRole("button", { name: "Not now" }).click();
    await expect(ask).toBeFocused();
    expect(await readdir(global)).not.toContain("tools");
  });
});

test("what is on the computer is said and folded as ready; the rest is optional", { tag: "@real" }, async ({}, info) => {
  await welcome(info.project.name, async (computer) => {
    await program(computer.bin, "pixi", "pixi 0.99.1");
    await program(computer.bin, "latexmk", "Latexmk, John Collins, version 4.86");
    await provider(computer); await model(computer); await recents(computer); await isolation(computer);
  }, async (page, _app, _computer, shot) => {
    await expect(page.locator("#done > summary .label")).toHaveText("Ready");
    await shot("found");
    await page.locator("#done > summary").click();
    await expect(line(page, "The agent")).toContainText("Ollama");
    await expect(line(page, "Notebooks and scripts")).toContainText("pixi 0.99.1 · your own copy, never changed by the application");
    await expect(line(page, "PDF of your manuscripts")).toContainText("your own copy, never changed by the application");
    // A copy of the person's own is never offered to be removed; the application's own model is.
    await expect(ready(page).getByRole("button", { name: "Remove pixi" })).toHaveCount(0);
    await line(page, "Search by meaning").getByRole("button", { name: "Remove the search model" }).click();
    if ((await page.locator("#later").count()) > 0) await page.locator("#later > summary").click();
    await expect(line(page, "Search by meaning").getByRole("button", { name: "Download the search model…" })).toBeVisible();
    // The list of projects: what each held, when it was open, and its folder from the home folder.
    const rows = page.getByRole("list", { name: "Recent projects" }).getByRole("listitem");
    await expect(rows.nth(0)).toContainText(/Blade fatigue study~\/research\/blade-fatigue-study214 references · 3 manuscriptsToday, \d\d:\d\d/);
    await expect(rows.nth(1)).toContainText("86 references · 1 manuscriptYesterday");
    await expect(rows.nth(2)).toContainText("41 references · 2 notebooks");
    await expect(rows.nth(4).locator(".recent-when")).toHaveCount(0);
    // Cleared: the page is the one of the first run, and the focus is where work begins.
    await page.getByRole("button", { name: "Clear list" }).click();
    await expect(page.getByRole("region", { name: "Recent projects" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New project…" })).toBeFocused();
    await shot("cleared");
  });
});

test("the downloads run with no project open: progress, cancel, ready, remove", { tag: "@real" }, async ({}, info) => {
  const releases = [await serveFakePixiRelease("slow"), await serveFakeRelease("good"), await serveFakeLtexRelease("good")];
  await welcome(info.project.name, provider, async (page, _app, _computer, shot) => {
    const pixi = line(page, "Notebooks and scripts");
    await pixi.getByRole("button", { name: "Download pixi…" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click();
    const cancel = pixi.getByRole("button", { name: "Cancel the download of pixi" });
    await expect(cancel).toBeFocused();
    await expect(pixi.getByRole("progressbar", { name: "Download of pixi" })).toBeVisible();
    await expect(pixi).toContainText("You can go on working.");
    await shot("downloading");
    await cancel.click();
    await expect(pixi.getByRole("button", { name: "Download pixi…" })).toBeFocused();
    const tex = line(page, "PDF of your manuscripts");
    await tex.getByRole("button", { name: "Download Tectonic…" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click();
    // It moves to what is ready.
    await page.locator("#done > summary").click();
    await expect(page.locator("#done .row-title")).toContainText(["PDF of your manuscripts"]);
    await expect(tex).toContainText("in the application’s folder");
    await tex.getByRole("button", { name: "Remove Tectonic" }).click();
    await expect(page.locator("#missing").getByRole("button", { name: "Download Tectonic…" })).toBeVisible();
  }, releases);
});

for (const { mode, title, name, serve, head, text } of [
  { mode: "drop", title: "Notebooks and scripts", name: "pixi", serve: serveFakePixiRelease, head: "Not downloaded", text: /^The connection to \S+ closed\. Nothing was installed\. Until then, notebooks open but cannot run\.$/ },
  { mode: "wrong-hash", title: "PDF of your manuscripts", name: "Tectonic", serve: serveFakeRelease, head: "Not installed", text: /^The file is not the one expected, so it was deleted\. Until then, you can write but not make a PDF\.$/ },
  { mode: "offline", title: "Notebooks and scripts", name: "pixi", serve: serveFakePixiRelease, head: "No network", text: /^There is no network, so pixi cannot be downloaded now\. Until then, notebooks open but cannot run\.$/ },
] satisfies { mode: FakeMode; title: string; name: string; serve(mode: FakeMode): Promise<FakeRelease>; head: string; text: RegExp }[])
  test(`a download that goes wrong (${mode}) says so in its row, with the way to try again`, { tag: "@real" }, async ({}, info) => {
    const release = await serve(mode);
    await welcome(info.project.name, provider, async (page, _app, _computer, shot) => {
      const row = line(page, title);
      await row.getByRole("button", { name: `Download ${name}…` }).click();
      expect(release.served()).toBe(0);
      await page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click();
      await expect(row.getByRole("alert")).toHaveText(head);
      await expect(row.locator(".meta")).toHaveText(text);
      await expect(row.getByRole("button", { name: "Try again" })).toBeFocused();
      await shot(`went-wrong-${mode}`);
    }, [release]);
  });

test("Settings opens with no project, for all projects, and the mark comes back to Welcome", { tag: "@real" }, async ({}, info) => {
  await welcome(info.project.name, async () => {}, async (page, _app, _computer, shot) => {
    const welcomePage = page.getByRole("main", { name: "Welcome", exact: true });
    await ready(page).getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("main", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("button", { name: "This project" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-disabled", "true");
    await shot("settings");
    await page.getByRole("link", { name: "Welcome screen" }).click();
    await expect(welcomePage).toBeVisible();
    await page.getByRole("link", { name: /^Kinquiria \d+\.\d+\.\d+$/ }).click();
    await expect(page.getByRole("heading", { name: "About", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Permissions" }).click();
    await expect(page.getByRole("list", { name: "Isolation" })).toContainText(/run isolated/);
    await shot("permissions");
  });
});

test("a project whose description has an error says the line, opens that file, and is tried again", { tag: "@real" }, async ({}, info) => {
  await welcome(info.project.name, async () => {}, async (page, app, { home }, shot) => {
    const broken = join(home, "untitled-study");
    const file = join(broken, ".kinquiria", "project.yaml");
    await mkdir(join(broken, ".kinquiria"), { recursive: true });
    await writeFile(file, "schema: kinquiria.project/1\nproject:\n  title: \"Untitled\n");
    await app.evaluate(({ shell }) => { (globalThis as any).opened = []; shell.openPath = async (path: string) => { (globalThis as any).opened.push(path); return ""; }; });
    await chooseNativeFolder(app, broken);
    await page.getByRole("button", { name: "Open project…" }).click();
    const card = page.getByRole("dialog", { name: "untitled-study" });
    await expect(card.getByRole("alert")).toHaveText("This project could not be opened");
    await expect(card).toContainText(/Its description, \.kinquiria\/project\.yaml, has an error in line \d+\. Nothing was changed\./);
    await expect(card.getByRole("button", { name: "Try again" })).toBeFocused();
    await shot("failed");
    await card.getByRole("button", { name: "Open the file" }).click();
    await expect.poll(() => app.evaluate(() => (globalThis as any).opened)).toEqual([file]);
    await writeFile(file, "schema: kinquiria.project/1\nproject:\n  id: untitled-0001\n  title: Untitled study\n");
    await card.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
  });
});

test("Welcome opens without a focus ring, and choosing a theme with the mouse leaves none", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-welcome-"));
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"));
  try {
    // Not `startupPage`: it presses the theme button from a script, which is not what a person does.
    const page = await app.firstWindow();
    await page.waitForLoadState("load");
    await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]!; window.setContentSize(1440, 900); window.showInactive(); });
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    const ring = () => page.evaluate(() => document.querySelector(":focus-visible")?.outerHTML.slice(0, 120) ?? null);
    expect(await ring()).toBeNull();
    await page.getByRole("button", { name: /^Theme:/ }).click();
    await page.getByRole("menuitemradio", { name: info.project.name === "dark" ? "Dark" : "Light" }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    expect(await ring()).toBeNull();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the assistant of the first start never opens over what the person has begun", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-welcome-"));
  // A computer that takes its time to answer: the person is faster.
  const bin = join(dir, "bin");
  await mkdir(bin);
  for (const name of ["pixi", "tectonic", "bwrap"]) {
    await writeFile(join(bin, name), "#!/bin/sh\nsleep 5\necho 1.0.0\n");
    await chmod(join(bin, name), 0o755);
  }
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"), undefined, { PATH: `${bin}:${process.env.PATH}` }, true);
  try {
    const page = await startupPage(app, info.project.name);
    const guide = page.getByRole("dialog", { name: "Set up this computer", exact: true });
    const form = page.getByRole("dialog", { name: "New project", exact: true });
    const looking = page.locator("#setup-note", { hasText: "Looking at this computer…" });
    await page.getByRole("button", { name: "New project…", exact: true }).click();
    await expect(form).toBeVisible();
    await expect(looking).toHaveCount(1);
    await expect(looking).toHaveCount(0);
    await expect(guide).toHaveCount(0);
    // It was not seen, so it opens when the person goes back.
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(guide).toBeVisible();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Switch project lists the other projects and never the open one, also when they have the same name", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-welcome-"));
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"));
  try {
    const page = await startupPage(app, info.project.name);
    const create = async (parent: string) => {
      await mkdir(join(dir, parent));
      await page.getByRole("button", { name: "New project…", exact: true }).last().click();
      await page.getByRole("textbox", { name: "Name", exact: true }).fill("Untitled study");
      await chooseNativeFolder(app, join(dir, parent));
      await page.getByRole("button", { name: "Change…", exact: true }).click();
      await page.getByRole("button", { name: "Create project", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator(".start-head code")).toContainText(`${parent}/Untitled study`);
    };
    const switcher = page.getByRole("dialog", { name: "Switch project" });
    const paths = switcher.locator(".recent-path");
    await create("one");
    await page.getByTitle("Switch project", { exact: true }).click();
    // Escape does not close it, however often it is pressed: the browser would close it by itself the second time.
    await expect(switcher).toBeVisible();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
    await expect(switcher).toBeVisible();
    // The first screen is not reached with a project open: what only it had is here too.
    await expect(switcher.getByRole("button", { name: "Open an example…" })).toBeVisible();
    await expect(switcher.getByRole("button", { name: "Open a review copy…" })).toBeVisible();
    await create("two");
    await page.getByTitle("Switch project", { exact: true }).click();
    await expect(paths).toHaveText([/one\/Untitled study$/]);
    await switcher.locator(".recent-row").click();
    await expect(page.locator(".start-head code")).toContainText("one/Untitled study");
    await page.getByTitle("Switch project", { exact: true }).click();
    await expect(paths).toHaveText([/two\/Untitled study$/]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the first start goes step by step: the commands of this system, a LaTeX to choose, and it opens by itself once", { tag: "@real" }, async ({}, info) => {
  const release = await serveFakeRelease("good");
  await welcome(info.project.name, async (computer) => {
    // A small TeX Live, with no Biber; nothing isolates a command.
    await program(computer.bin, "pdflatex", "pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)");
    await program(computer.bin, "bibtex", "BibTeX 0.99e (TeX Live 2026)");
  }, async (page, _app, computer, shot) => {
    const guide = page.getByRole("dialog", { name: "Set up this computer", exact: true });
    const step = (name: string | RegExp) => guide.getByRole("navigation", { name: "Steps" }).getByRole("button", { name }).click();
    await expect(guide).toContainText("Fedora Linux 44.");
    await expect(guide.getByRole("button", { name: "Next", exact: true })).toBeFocused();
    await guide.getByRole("button", { name: "Next", exact: true }).click();
    await expect(guide).toContainText("LaTeX: TeX Live 2026");
    // This TeX Live is not the one the system installed, so its own manager is named.
    await expect(guide.locator(".command code")).toHaveText("sudo tlmgr install biber");
    await shot("guide-pdf-own");
    // Tectonic comes beside it, and nothing changes until the person says so.
    await guide.getByRole("button", { name: "Download Tectonic…" }).click();
    await page.getByRole("dialog", { name: "Download Tectonic?" }).getByRole("button", { name: "Download", exact: true }).click();
    const own = guide.getByRole("radio", { name: /TeX Live 2026/ }), tectonic = guide.getByRole("radio", { name: /Tectonic/ });
    await expect(own).toBeChecked();
    await tectonic.click();
    await expect(tectonic).toBeChecked();
    await shot("guide-pdf-both");
    expect(JSON.parse(await readFile(join(computer.global, "settings.json"), "utf8")).values["manuscript.latex"]).toBe("application");
    await step(/Isolation/);
    await expect(guide.locator(".command code")).toHaveText("sudo dnf install bubblewrap socat ripgrep");
    await shot("guide-isolation");
    // What is installed meanwhile in a terminal is found.
    await isolation(computer);
    await guide.getByRole("button", { name: "Look again" }).click();
    await expect(guide).toContainText("The agent’s commands run isolated.");
    await guide.getByRole("button", { name: "Close", exact: true }).click();
    await expect(guide).toHaveCount(0);
    expect(JSON.parse(await readFile(join(computer.global, "settings.json"), "utf8")).values["startup.guideSeen"]).toBe(true);
    await ready(page).getByRole("button", { name: "Step by step…" }).click();
    await expect(guide).toBeVisible();
  }, [release], true);
});

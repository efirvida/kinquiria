import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { openManuscriptParity, seedManuscriptParity } from "./manuscript-parity.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * T4.1: `manuscript.build` is real, and the manuscript viewer shows what came of it. This machine has no latexmk or Tectonic, so a
 * fake `latexmk` is put on the server's PATH: it writes a small valid PDF and exits 0, or prints a LaTeX error and exits 1.
 * With T41_SHOTS set, the Build panel is photographed beside files-manuscript.html#build, in both themes, into .playwright-mcp/t41/.
 */

const PAGES = 9;

/** A valid PDF of `PAGES` pages of Letter size, each with a line of text, written with its cross-reference table. */
function samplePdf(): string {
  const objects: string[] = [];
  const kids = Array.from({ length: PAGES }, (_, index) => 4 + index * 2);
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${PAGES} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>");
  for (let index = 0; index < PAGES; index++) {
    const stream = `BT /F1 20 Tf 72 700 Td (Fatigue life of bonded joints, page ${index + 1}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

/** The server's PATH is one directory (`<temp>/bin`); `latexmk` goes there. Only shell builtins are used: nothing else is on that PATH. */
async function fakeLatexmk(app: LibraryApp, outcome: "built" | "failed"): Promise<void> {
  const bin = join(dirname(app.credentialsPath), "bin");
  await mkdir(bin, { recursive: true });
  const script =
    outcome === "built"
      ? `#!/bin/sh
for arg in "$@"; do
  case "$arg" in -outdir=*) out="\${arg#-outdir=}";; esac
  file="$arg"
done
stem="\${file%.tex}"
i=0
while [ $i -lt 700000 ]; do i=$((i+1)); done
printf '%s' '${samplePdf()}' > "$out/$stem.pdf"
echo "This is pdfTeX (a stand-in latexmk for the tests)"
exit 0
`
      : `#!/bin/sh
echo "This is pdfTeX (a stand-in latexmk for the tests)"
echo "./main.tex:12: Undefined control sequence."
echo "! Undefined control sequence."
echo "l.12 \\\\oops"
exit 1
`;
  await writeFile(join(bin, "latexmk"), script);
  await chmod(join(bin, "latexmk"), 0o755);
}

/** files-manuscript.html draws "5 changed" in the status bar: a git project with that many changes. */
function seedChanges(dir: string): void {
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      stdio: "ignore",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    });
  const notes = ["batch-notes.txt", "spectrum-notes.txt", "results-notes.txt"];
  for (const name of notes) writeFileSync(join(dir, name), "first\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  for (const name of notes) appendFileSync(join(dir, name), "second\n");
  for (const name of ["sn-curve.txt", "fractograph-notes.txt"]) writeFileSync(join(dir, name), "new\n");
}

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const bar = (page: Page) => page.getByRole("contentinfo", { name: "Status bar" });
const pane = (page: Page) => page.getByRole("region", { name: "PDF preview" });

async function open(page: Page, app: LibraryApp, theme: string): Promise<void> {
  await seedManuscriptParity(app);
  seedChanges(app.fixture.projectDir);
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await openApp(page, app, "#/files");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  await openManuscriptParity(page, "build");
  await dock(page).getByRole("button", { name: "Build PDF" }).waitFor();
}

test("a build that worked shows the mockup's build line, the status item and the PDF in the pane", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  await expect(dock(page).getByText("No build yet")).toBeVisible();
  await dock(page).getByRole("button", { name: "Build PDF" }).click();

  const card = dock(page).getByRole("article", { name: "Last build" });
  await expect(dock(page).getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(card.locator(".build-line")).toHaveText(/^Last build: latexmk, \d+\.\d s$/);
  await expect(card.locator(".build-line .i")).toHaveClass(/is-on/);
  await expect(card.getByText(`main.pdf · ${PAGES} pages`)).toBeVisible();

  const item = bar(page).getByRole("button", { name: /^build ✓ \d+\.\d s$/ });
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute("title", /^Last build: latexmk, \d+\.\d s$/);

  // The built PDF is the Reader's own page column: a canvas per drawn page, the page count in the head and in the scroll area's name.
  await expect(pane(page).locator("canvas.rd-canvas").first()).toBeVisible();
  await expect(pane(page).getByText(`page 1 of ${PAGES}`, { exact: true })).toBeVisible();
  await expect(pane(page).getByLabel(`PDF page 1 of ${PAGES}`)).toBeVisible();
  await expect(pane(page).getByText("main.pdf", { exact: true })).toBeVisible();

  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "built");
});

test("a build that failed says why in the Build panel, the PDF pane and the status bar", async ({ page, app }, info) => {
  await fakeLatexmk(app, "failed");
  await open(page, app, info.project.name);
  await dock(page).getByRole("button", { name: "Build PDF" }).click();
  await expect(dock(page).getByText("Failed", { exact: true })).toBeVisible();
  await expect(dock(page).getByRole("article", { name: "Last build" }).getByText("latexmk stopped with exit status 1")).toBeVisible();
  await expect(pane(page).getByText("latexmk stopped with exit status 1")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "build failed" })).toHaveAttribute("title", "latexmk stopped with exit status 1");
  await expect(pane(page).locator("canvas")).toHaveCount(0);
  if (process.env.T41_SHOTS) await photograph(page, info.project.name, "failed");
});

test("a second Build while one runs is refused and the state says so in words", async ({ page, app }, info) => {
  await fakeLatexmk(app, "built");
  await open(page, app, info.project.name);
  const first = app.call("manuscript.build", { path: "manuscript/main.tex" });
  await expect(async () => {
    await expect(app.call("manuscript.build", { path: "manuscript/main.tex" })).rejects.toThrow(/already being built/);
  }).toPass({ timeout: 10_000 });
  await first;
});

/** The app's Build panel and the mockup's, one beside the other. */
async function photograph(page: Page, theme: string, state: "built" | "failed"): Promise<void> {
  const out = join(root, ".playwright-mcp/t41");
  mkdirSync(out, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  const app = await page.screenshot();
  writeFileSync(join(out, `app-build-${state}-${theme}.png`), app);
  if (state === "failed") return;
  const server = await startServer();
  const context = await page.context().browser()!.newContext({ colorScheme: theme === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    await guardNetwork(context, server.origin, []);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/files-manuscript.html?theme=${theme}#build`, { waitUntil: "networkidle" });
    await mockup.evaluate(() => document.fonts.ready);
    const mock = await mockup.screenshot();
    writeFileSync(join(out, `mockup-build-${theme}.png`), mock);
    const both = await context.newPage();
    await both.setViewportSize({ width: 2880, height: 900 });
    await both.setContent(
      `<body style="margin:0;display:flex"><div style="width:1440px"><img src="data:image/png;base64,${mock.toString("base64")}" width="1440"></div><div style="width:1440px"><img src="data:image/png;base64,${app.toString("base64")}" width="1440"></div></body>`,
    );
    writeFileSync(join(out, `side-by-side-build-${theme}.png`), await both.screenshot());
  } finally {
    await context.close();
    await server.close();
  }
}

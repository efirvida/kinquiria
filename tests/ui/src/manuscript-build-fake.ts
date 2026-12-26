import { existsSync } from "node:fs";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";

/**
 * The stand-ins the manuscript build is tested with. This machine has no latexmk or Tectonic, so a fake `latexmk` is put on the
 * server's PATH: it writes a small valid PDF and exits 0, prints LaTeX errors and exits 1, or waits until a test lets it end.
 */

export const PAGES = 9;

/** A valid PDF of `PAGES` pages of Letter size, each with a line of text, written with its cross-reference table. */
export function samplePdf(): string {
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
export type Outcome = "built" | "held" | "failed" | "long";
export const binOf = (app: LibraryApp): string => join(dirname(app.credentialsPath), "bin");

/** A fake `latexmk`. `held` waits until `<bin>/release` exists (a test decides when a build ends); `long` prints more than the 256 KiB the server keeps. */
export async function fakeLatexmk(app: LibraryApp, outcome: Outcome): Promise<void> {
  const bin = binOf(app);
  await mkdir(bin, { recursive: true });
  await rm(join(bin, "release"), { force: true });
  await rm(join(bin, "started"), { force: true });
  const writesPdf = `for arg in "$@"; do
  case "$arg" in -outdir=*) out="\${arg#-outdir=}";; esac
  file="$arg"
done
stem="\${file%.tex}"
printf '%s' '${samplePdf()}' > "$out/$stem.pdf"
echo "This is pdfTeX (a stand-in latexmk for the tests)"
exit 0
`;
  const errors = `i=0
while [ $i -lt 40 ]; do echo "(./sections/methods.tex [$i])"; i=$((i+1)); done
printf '%s\\n' "./main.tex:24: Undefined control sequence."
printf '%s\\n' "l.24 ...ults the mean life was \\\\meanlife"
printf '%s\\n' "                                         {} cycles."
printf '%s\\n' "./sections/methods.tex:17: LaTeX Error: File 'coupon-setup.pdf' not found."
printf '%s\\n' "./sections/results.tex:8: Missing \$ inserted."
printf '%s\\n' "Latexmk: Errors, so I did not complete making targets"
exit 1
`;
  // The application asks every tool for its version before any build; the stand-in answers that without building.
  const version = `case "$1" in --version) echo "latexmk (a stand-in for the tests)"; exit 0;; esac
`;
  const scripts: Record<Outcome, string> = {
    built: `#!/bin/sh
${version}i=0
while [ $i -lt 20000 ]; do i=$((i+1)); done
${writesPdf}`,
    held: `#!/bin/sh
${version}: > "${join(bin, "started")}"
while [ ! -e "${join(bin, "release")}" ]; do :; done
${writesPdf}`,
    failed: `#!/bin/sh
${version}echo "This is pdfTeX (a stand-in latexmk for the tests)"
${errors}`,
    long: `#!/bin/sh
${version}i=0
while [ $i -lt 4000 ]; do
  echo "(./sections/results.tex [$i] Overfull hbox in paragraph at lines 61--64 of the long generated log)"
  i=$((i+1))
done
${errors}`,
  };
  await writeFile(join(bin, "latexmk"), scripts[outcome]);
  await chmod(join(bin, "latexmk"), 0o755);
}


/** Lets a `held` build end. */
export async function release(app: LibraryApp): Promise<void> {
  await writeFile(join(binOf(app), "release"), "");
}

/** Waits until a `held` build has started, so that the server is known to be building. */
export async function started(app: LibraryApp): Promise<void> {
  await expect.poll(() => existsSync(join(binOf(app), "started")), { timeout: 15_000 }).toBe(true);
}

/**
 * The server's limit is five minutes and is not an option of the server a test starts, so a timeout is the server's own shape
 * (`manuscript.build`, cause "timeout", the reason its service words) put on the wire by the test.
 */
const stubTimeout = (page: Page, truncated: boolean) =>
  stubFailed(page, {
    cause: "timeout",
    reason: "latexmk was stopped after the time limit",
    exit: null,
    log: "(./sections/results.tex [4] [5] [6] [7]\n[8] [9] [10]\nRun number 3 of rule 'pdflatex'\n",
    logTruncated: truncated,
    tool: "latexmk",
    durationMs: 300_000,
  });

async function stubFailed(page: Page, result: object): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "manuscript.build") return route.continue();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        id: body.id,
        ok: true,
        result: {
          status: "failed", exit: 1, errors: [], log: "", logTruncated: false, ...result,
        },
      }),
    });
  });
}

/** The states of the build in files-manuscript.html, by their address. */
export type BuildParityState =
  | "built" | "waiting" | "building" | "building-first" | "failed" | "lacks-package" | "lacks-biber" | "timeout" | "unresolved" | "notes" | "off" | "conflict" | "unavailable" | "log";

/**
 * Reaches a state of the build the way a person does, from main.tex open and built once (`#timeout` and `#unavailable` have never made
 * a PDF). The stand-in latexmk ends each build as the state says; the texts, the menu and the panel are the application's.
 */
export async function driveBuild(page: Page, app: LibraryApp, state: BuildParityState): Promise<void> {
  const button = page.locator(".fx-head .fx-state");
  const build = () => page.keyboard.press("Control+Alt+b");
  const type = async () => {
    await page.getByRole("textbox", { name: "main.tex source" }).focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("% ");
  };
  const problems = async (tab?: string) => {
    await button.click();
    await page.getByRole("menuitem", { name: "Problems and log" }).click();
    if (tab !== undefined) await page.getByRole("tablist", { name: "Problems" }).getByRole("tab", { name: tab }).click();
  };
  switch (state) {
    case "built":
      return;
    case "waiting":
      await type();
      await expect(button).toHaveText("Builds when you pause");
      return;
    case "building":
      await fakeLatexmk(app, "held");
      await build();
      await started(app);
      await expect(button).toHaveText("Building…");
      return;
    case "building-first": {
      // The Tectonic of the application with no package yet: what the server says of it, and a build that does not end.
      await page.route("**/rpc", async (route) => {
        const { id, method } = route.request().postDataJSON() as { id: string; method: string };
        if (method === "manuscript.build") return;
        if (method !== "manuscript.toolchain") return route.fallback();
        const own = { tool: "tectonic", path: "/app/tectonic" };
        const managed = { installed: true, inUse: true, keptIn: "/app", cacheDir: "/app/cache", cacheBytes: 0 };
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({ id, ok: true, result: { engines: [], drivers: [], bibliography: [], route: own, managed } }),
        });
      });
      // The toolchain is asked for when a file of the manuscript is opened.
      const tabs = page.getByRole("tablist", { name: "Open files" });
      await tabs.getByRole("tab", { name: "results.tex" }).click();
      const asked = page.waitForResponse((response) => response.request().postDataJSON()?.method === "manuscript.toolchain");
      await tabs.getByRole("tab", { name: "main.tex" }).click();
      await asked;
      await build();
      await expect(button).toHaveText("Building…");
      return;
    }
    case "failed":
    case "log":
      await fakeLatexmk(app, "failed");
      await build();
      await expect(button).toHaveText("Build failed, 3 problems");
      return problems(state === "log" ? "Log" : undefined);
    // What a real LaTeX prints for these two is in the tests of the server.
    case "lacks-package":
    case "lacks-biber":
      await stubFailed(page, state === "lacks-package"
        ? { cause: "exit", reason: "pdflatex stopped with exit status 1", tool: "pdflatex", durationMs: 400, lacks: { files: ["biblatex.sty"], command: "sudo dnf install 'tex(biblatex.sty)'" } }
        : { cause: "not_started", reason: "this document makes its bibliography with Biber", tool: "tectonic", durationMs: 1200, lacks: { files: [], program: "biber", tectonic: true } });
      await build();
      await expect(button).toHaveText("Build failed, 1 problem");
      return problems();
    case "timeout":
      await stubTimeout(page, true);
      await build();
      await expect(button).toHaveText("Build stopped");
      return problems();
    case "unresolved":
      // The lines were in the text from the start (`UNRESOLVED_LINES`, a seed of the project).
      await expect(button).toHaveText("Built, 4 not found", { timeout: 15_000 });
      return problems();
    case "notes":
      return problems();
    case "off":
      await button.click();
      await page.getByRole("menuitemcheckbox", { name: "Build automatically" }).click();
      await type();
      await expect(button).toHaveText("PDF out of date");
      return;
    case "conflict":
      await type();
      await writeFile(join(app.fixture.projectDir, "main.tex"), "% changed outside\n", { flag: "a" });
      await expect(button).toHaveText("Build paused", { timeout: 15_000 });
      return;
    case "unavailable":
      await expect(button).toHaveText("No LaTeX");
      return;
  }
}

/** One citation no source answers to, and a figure, a table and a value the project does not have. The build finds them itself. */
export const UNRESOLVED_LINES = [
  String.raw`Earlier work \cite{haverkamp2019} found the same.`,
  String.raw`\kqfigure{R-8b04d6e1}`,
  String.raw`\kqtable{R-c52e7a90}`,
  String.raw`\kqvalue{C-009/mean}`,
];

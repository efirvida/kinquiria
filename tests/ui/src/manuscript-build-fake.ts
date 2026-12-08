import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { GENERATED_MARK } from "../../../packages/workbench-server/src/bibliography.ts";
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
  const errors = `printf '%s\\n' "./main.tex:12: Undefined control sequence."
printf '%s\\n' "! Undefined control sequence."
printf '%s\\n' "l.12 \\oops"
printf '%s\\n' "./sections/results.tex:8: Missing \$ inserted."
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
export async function stubTimeout(page: Page, truncated: boolean): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "manuscript.build") return route.continue();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        id: body.id,
        ok: true,
        result: {
          status: "failed",
          cause: "timeout",
          reason: "latexmk was stopped after the time limit",
          exit: null,
          errors: [],
          log: "(./sections/results.tex [4] [5] [6] [7]\n[8] [9] [10]\nRun number 3 of rule 'pdflatex'\n",
          logTruncated: truncated,
          tool: "latexmk",
          durationMs: 300_000,
        },
      }),
    });
  });
}

/** The states of files-manuscript-build.html, by their address. */
export type BuildParityState = "failed" | "timeout" | "unavailable" | "building" | "built" | "built-unresolved" | "built-notes";

/**
 * Reaches a state of files-manuscript-build.html the way a person does, from the Build tab of the open main.tex. The mockup draws a
 * PDF beside the source in #built, #failed and #building (the failed and the running build keep the last good one, marked out of
 * date), and none in #timeout and #unavailable; its log is cut in #failed and #timeout.
 */
export async function driveBuildState(page: Page, app: LibraryApp, state: BuildParityState): Promise<void> {
  const dock = page.getByRole("complementary", { name: "Dock" });
  const press = () => dock.getByRole("button", { name: /^Build PDF/ }).click();
  const pane = page.getByRole("region", { name: "PDF preview" });
  const chip = (text: string) => dock.locator(".dock-head .chip", { hasText: text });
  if (state === "failed" || state === "building" || state === "built" || state === "built-unresolved" || state === "built-notes") {
    // The sample's refs.bib is a person's file, which the build leaves alone and says so in a note. The draft's #built, #failed and
    // #building have no note; only #built-unresolved and #built-notes have exactly this one. So the others get a refs.bib the build may rewrite.
    if (state !== "built-unresolved" && state !== "built-notes") {
      const file = join(app.fixture.projectDir, "manuscript", "refs.bib");
      await writeFile(file, `${GENERATED_MARK}\n\n${await readFile(file, "utf8")}`);
    }
    await fakeLatexmk(app, "built");
    await press();
    await expect(chip(state === "built-unresolved" ? "Succeeded, 4 not resolved" : "Succeeded")).toBeVisible();
    await expect(pane.locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  }
  if (state === "failed") {
    await fakeLatexmk(app, "long");
    await press();
    await expect(chip("Failed")).toBeVisible();
    await expect(pane.locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  } else if (state === "building") {
    await fakeLatexmk(app, "held");
    await press();
    await started(app);
    await expect(chip("Building")).toBeVisible();
    await expect(pane.locator("canvas.rd-canvas").first()).toBeVisible({ timeout: 20_000 });
  } else if (state === "timeout") {
    await stubTimeout(page, true);
    await press();
    await expect(chip("Timed out")).toBeVisible();
  } else if (state === "unavailable") {
    // No LaTeX on the server's PATH: the panel says so on its own, and has a link where Build PDF was.
    await expect(chip("Unavailable")).toBeVisible();
  }
}

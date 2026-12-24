import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { buildAnchor, type Rect } from "../../../packages/library/dist/annotations.js";
import type { LibraryApp } from "./library-app.ts";

/** What the reader's journeys and its parity states share: the PDF, a selection in it, its notes, its dock. */
export const PDF = join(import.meta.dirname, "../fixtures/reader/okonkwo-2019.pdf");

/** A small PDF with these lines of text on each page; a page without lines is a grey box, as a scan would be. */
export function pdfOf(pages: readonly (readonly string[])[]): Buffer {
  return pdfDrawn(
    pages.map((lines) =>
      lines.length === 0
        ? "0.8 g 100 500 400 150 re f\n"
        : `BT /F1 14 Tf 72 720 Td 18 TL ${lines.map((line) => `(${escaped(line)}) Tj T*`).join(" ")} ET\n`,
    ),
  );
}
const escaped = (line: string) => line.replace(/[\\()]/g, "\\$&");
/** Words at a place of the page, as a content stream writes them. */
export const wordsAt = (x: number, y: number, words: string, size = 11) => `BT /F1 ${size} Tf ${x} ${y} Td (${escaped(words)}) Tj ET\n`;

/** A small PDF with these content streams, one for each page. */
export function pdfDrawn(pages: readonly string[]): Buffer {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, at) => `${4 + at * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((stream, at) => {
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + at * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
      ];
    }),
  ];
  let text = "%PDF-1.4\n";
  const offsets = bodies.map((body, at) => {
    const offset = text.length;
    text += `${at + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = text.length;
  text += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  text += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(text, "latin1");
}

/** Puts a file in the project, and gives its address in the reader. */
export function place(app: LibraryApp, path: string, bytes: Buffer = readFileSync(PDF)): string {
  const file = join(app.fixture.projectDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  return `#/reader?path=${encodeURIComponent(path)}`;
}

/** The page's text layer holds words, so a selection can be made by script (a mouse drag does the same). */
export async function select(page: Page, from: string, to: string = from): Promise<void> {
  await page.evaluate(
    ([a, b]) => {
      const spans = [...document.querySelectorAll<HTMLElement>(".rd-text > span")];
      const first = spans.find((s) => s.textContent?.includes(a as string));
      const last = spans.find((s) => s.textContent?.includes(b as string));
      if (!first?.firstChild || !last?.firstChild) throw new Error("text not found");
      const range = document.createRange();
      range.setStart(first.firstChild, (first.textContent as string).indexOf(a as string));
      range.setEnd(last.firstChild, (last.textContent as string).indexOf(b as string) + (b as string).length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      first.closest(".rd-page")?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    [from, to],
  );
}

export const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
export const dockTab = (page: Page, name: "Agent" | "Details" | "Notes") =>
  dock(page).getByRole("tab", { name, exact: true }).click();
/** The text layer of one page of the column (every page near the viewport has its own). */
export const pageText = (page: Page, number: number) =>
  page.locator(`.rd-slot[data-page="${number}"] .rd-text`);
export const notes = (page: Page) => page.getByRole("list", { name: "Notes on this source" });
export const noteCount = (page: Page, count: number) =>
  expect(page.getByRole("heading", { name: `Notes on this source ${count}` })).toBeVisible();
export const tool = (page: Page, name: "Hand" | "Select" | "Highlight" | "Note" | "Figure") =>
  page.getByRole("group", { name: "Tool", exact: true }).getByRole("button", { name, exact: true });
/** The rows of the toolbar's "…" and of its zoom. */
export async function more(page: Page, name: string): Promise<void> {
  await page.locator("#rd-more").click();
  await page.getByRole("menu").getByText(name, { exact: true }).click();
}
export async function zoom(page: Page, name: "Zoom in" | "Zoom out" | "Fit width" | "Fit page"): Promise<void> {
  await page.locator("#rd-zoom").click();
  await page.getByRole("menuitem", { name }).click();
}

/** Every note of the project that is on a PDF, by its path. */
export function notesOnDisk(app: LibraryApp): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".md") && readFileSync(path, "utf8").includes("anchor: {")) out.push(path);
    }
  };
  walk(app.fixture.projectDir);
  return out;
}

export interface Seed {
  /** The words it is on; without them it is on the whole source. */
  readonly words?: string;
  readonly text?: string;
  readonly color?: "yellow" | "green" | "blue" | "pink" | "orange";
  readonly tags?: readonly string[];
  readonly byAgent?: boolean;
}

/** Writes a note through the server, on words of a page that is drawn; gives the path of its file. */
export async function seedNote(page: Page, app: LibraryApp, where: { path: string } | { qualifiedRef: string }, byteHash: string, seed: Seed): Promise<string> {
  const found =
    seed.words === undefined
      ? { page: 1, rects: [] as Rect[] }
      : await page.evaluate((words) => {
          const span = [...document.querySelectorAll<HTMLElement>(".rd-text > span")].find((s) => s.textContent?.includes(words));
          const sheet = span?.closest<HTMLElement>(".rd-page");
          const slot = span?.closest<HTMLElement>(".rd-slot");
          if (!span?.firstChild || !sheet || !slot) throw new Error(`text not found: ${words}`);
          const range = document.createRange();
          const at = (span.textContent as string).indexOf(words);
          range.setStart(span.firstChild, at);
          range.setEnd(span.firstChild, at + words.length);
          const box = range.getBoundingClientRect();
          const over = sheet.getBoundingClientRect();
          const scale = over.width / 612;
          return {
            page: Number(slot.dataset.page),
            rects: [[(box.x - over.x) / scale, (box.y - over.y) / scale, box.width / scale, box.height / scale] as const],
          };
        }, seed.words);
  const made = (await app.call("references.create", {
    from: "pdf",
    ...where,
    kind: seed.text === undefined ? "highlight" : "note",
    text: seed.text ?? "",
    ...(seed.color === undefined ? {} : { color: seed.color }),
    ...(seed.tags === undefined ? {} : { tags: seed.tags }),
    anchor: buildAnchor({
      asset: byteHash,
      page: found.page,
      rects: found.rects,
      ...(seed.words === undefined ? {} : { quote: { pageText: seed.words, start: 0, end: seed.words.length } }),
    }),
  })) as { path: string };
  if (seed.byAgent) {
    const file = join(app.fixture.projectDir, made.path);
    writeFileSync(file, readFileSync(file, "utf8").replace('"by":"person"', '"by":"agent"'));
  }
  return made.path;
}

/** Adds a map with one note on it, so the note is in use. */
export function seedMap(app: LibraryApp, name: string, note: string): void {
  const dir = join(app.fixture.projectDir, "maps");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name}.canvas`),
    `${JSON.stringify({ nodes: [{ id: "n1", type: "file", file: note, x: 0, y: 0, width: 240, height: 120 }], edges: [] }, null, "\t")}\n`,
  );
}

/** What a folder of the person has, before it is a project (ADR-0113): enough to know it is the right one. Nothing is written. */
import { type Dirent, existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import { maskHidden } from "@kinquiria/formats";
import { ingest } from "@kinquiria/library";
import { collectCitations } from "./citations-scan.js";

export interface FolderLook {
  /** The document the others are part of, relative to the folder. */
  readonly manuscript?: string;
  /** The lists of references of that document, or those of the folder when it names none that is there. */
  readonly bibliographies: { readonly path: string; readonly references: number }[];
  readonly pdfs: number;
}

/** A folder larger than this is looked at as far as here: what is near the top comes first. */
const MAX_ENTRIES = 20_000;
/** Documents compared by what they bring in. */
const MAX_COMPARED = 6;
const MAX_TEX_BYTES = 2 * 1024 * 1024;
const MADE = new Set(["node_modules", "__pycache__", "venv", "build", "dist", "out"]);

/** The files of the three kinds, the nearest to the top first. */
async function filesOf(root: string): Promise<{ tex: string[]; bib: string[]; pdfs: number }> {
  const tex: string[] = [];
  const bib: string[] = [];
  let pdfs = 0;
  let seen = 0;
  let level = [root];
  while (level.length > 0 && seen < MAX_ENTRIES) {
    const next: string[] = [];
    for (const folder of level) {
      const entries: Dirent[] = await readdir(folder, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (++seen > MAX_ENTRIES) break;
        if (entry.name.startsWith(".")) continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (!MADE.has(entry.name)) next.push(path);
          continue;
        }
        if (!entry.isFile()) continue;
        const kind = extname(entry.name).toLowerCase();
        if (kind === ".tex") tex.push(path);
        else if (kind === ".bib") bib.push(path);
        else if (kind === ".pdf") pdfs++;
      }
    }
    level = next;
  }
  return { tex, bib, pdfs };
}

const depth = (root: string, path: string) => slashed(relative(root, path)).split("/").length;

/**
 * Whether LaTeX builds a file: it has `\begin{document}`, which a chapter has not. A picture or a chapter that can be built
 * alone is not a document of the person.
 */
export function isDocument(text: string): boolean {
  if (!text.includes("{document}")) return false;
  const seen = maskHidden(text);
  const [, own] = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/.exec(seen) ?? [];
  return /\\begin\s*\{document\}/.test(seen) && own !== "standalone" && own !== "subfiles";
}

/** The documents that LaTeX builds, those nearest to the top. Their class may be in a file of settings. */
async function documentsOf(root: string, tex: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const path of tex) {
    if (found[0] !== undefined && depth(root, path) > depth(root, found[0])) break;
    if (((await stat(path).catch(() => undefined))?.size ?? 0) > MAX_TEX_BYTES) continue;
    if (isDocument(await readFile(path, "latin1").catch(() => ""))) found.push(path);
    if (found.length === MAX_COMPARED) break;
  }
  return found;
}

const referencesIn = async (path: string): Promise<number> =>
  ingest("bibtex", await readFile(path, "utf8").catch(() => "")).entries.length;

export async function lookAtFolder(root: string): Promise<FolderLook> {
  const { tex, bib, pdfs } = await filesOf(root);
  let main: { path: string; files: number; bibliographies: string[] } | undefined;
  for (const path of await documentsOf(root, tex)) {
    const { files, bibliographies } = await collectCitations(root, path);
    if (main === undefined || files.length > main.files)
      main = {
        path,
        files: files.length,
        bibliographies: bibliographies.map((name) => join(dirname(path), name)),
      };
  }
  const named = [...new Set(main?.bibliographies ?? [])].filter(
    (path) => existsSync(path) && !relative(root, path).startsWith(".."),
  );
  const nearest = bib[0] === undefined ? 0 : depth(root, bib[0]);
  const lists = named.length > 0 ? named : bib.filter((path) => depth(root, path) === nearest);
  const bibliographies = (
    await Promise.all(
      lists.map(async (path) => ({
        path: slashed(relative(root, path)),
        references: await referencesIn(path),
      })),
    )
  ).filter(({ references }) => references > 0);
  return {
    ...(main === undefined ? {} : { manuscript: slashed(relative(root, main.path)) }),
    bibliographies,
    pdfs,
  };
}

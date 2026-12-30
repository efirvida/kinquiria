/**
 * Build. Figures and tables are copied or
 * generated from artifacts whose bytes still match the recorded hash; Pandoc is
 * only ever invoked as an external process.
 */

import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { contentHash } from "@kinquiria/core/content-hash";
import type { FileLedger } from "@kinquiria/ledger";
import { generateBib } from "./bib.js";
import { type NoteOf, type PrintedPage, renderReferences } from "./references.js";
import { type RenderProblem, type RenderResult, renderManuscript } from "./writing.js";

export interface BuildOptions {
  readonly outDir: string;
  readonly libraryRoot?: string;
  /** Where artifact `file` paths resolve from. Defaults to the ledger root. */
  readonly artifactRoot?: string;
  /** The project whose references `{{cite:R-xxxxxxxx}}` names (ADR-0063). Absent, such a citation is a problem. */
  readonly references?: {
    readonly projectDir: string;
    readonly noteOf: NoteOf;
    readonly printedPage?: PrintedPage;
  };
}

export interface BuildResult {
  readonly ok: boolean;
  readonly output: string;
  readonly problems: readonly RenderProblem[];
  readonly render: RenderResult;
}

export interface PandocJob {
  readonly input: string;
  readonly output: string;
  readonly bib?: string;
  readonly csl?: string;
  /** Needed for PDF output, for example `xelatex`. Absent for html/docx. */
  readonly pdfEngine?: string;
}

export interface PandocResult {
  readonly ok: boolean;
  readonly reason?: "pandoc_unavailable" | "pandoc_failed";
  readonly stderr?: string;
}

type Runner = (args: readonly string[]) => Promise<{ code: number; stderr: string }>;

const ARTIFACT = /\{\{(figure|table):([^{}]*)\}\}/g;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x !== ""));
}

const mdCell = (v: string) => v.replace(/\|/g, "\\|").replace(/\n/g, " ");

function tableMarkdown(csv: string, caption: string | undefined): string {
  const [head = [], ...body] = parseCsv(csv);
  const line = (r: string[]) => `| ${r.map(mdCell).join(" | ")} |`;
  const lines = [line(head), line(head.map(() => "---")), ...body.map(line)];
  return caption ? `${lines.join("\n")}\n\nTable: ${caption}` : lines.join("\n");
}

export async function buildManuscript(
  ledger: FileLedger,
  template: string,
  options: BuildOptions,
): Promise<BuildResult> {
  await ledger.reindex();
  const drift = new Set((await ledger.check()).drift.map((d) => d.path));
  const entities = ledger.indexedEntities();
  const artifactRoot = options.artifactRoot ?? ledger.root;
  const problems: RenderProblem[] = [];
  const copies: { from: string; to: string }[] = [];
  const used: { id: string; file: string; byteHash: string; target: string }[] = [];

  const resolved = template.replace(ARTIFACT, (placeholder, type: string, body: string) => {
    const id = body.trim();
    const fail = (code: RenderProblem["code"], detail: string) => {
      problems.push({ placeholder, code, detail });
      return placeholder;
    };
    const e = entities.find((x) => x.id === id && x.kind === "artifact");
    if (!e) return fail("artifact_unknown", `no admitted artifact ${id}`);
    if (drift.has(e.path))
      return fail("artifact_drifted", `${e.path} differs from its admitted revision`);
    let meta: { file?: string; byteHash?: string; caption?: string };
    try {
      meta = JSON.parse(readFileSync(join(ledger.root, e.path), "utf8"));
    } catch {
      return fail("artifact_missing", `cannot read ${e.path}`);
    }
    if (!meta.file || !meta.byteHash)
      return fail("artifact_missing", `${id} declares no file/byteHash`);
    const source = join(artifactRoot, meta.file);
    if (!existsSync(source)) return fail("artifact_missing", `${meta.file} not found`);
    const bytes = readFileSync(source);
    const actual = contentHash(bytes);
    if (actual !== meta.byteHash) {
      return fail(
        "artifact_drifted",
        `${meta.file} hashes to ${actual}, recorded ${meta.byteHash}`,
      );
    }
    const target = `figures/${id}${extname(meta.file)}`;
    used.push({ id, file: meta.file, byteHash: meta.byteHash, target });
    if (type === "figure") {
      copies.push({ from: source, to: target });
      return `![${meta.caption ?? id}](${target})`;
    }
    return tableMarkdown(bytes.toString("utf8"), meta.caption);
  });

  const cited =
    options.references === undefined
      ? undefined
      : renderReferences(resolved, { ...options.references, table: tableMarkdown });
  problems.push(...(cited?.problems ?? []));
  for (const { from, ...file } of cited?.files ?? []) {
    if (!used.some(({ id }) => id === file.id)) used.push(file);
    if (from !== "") copies.push({ from, to: file.target });
  }

  const render = await renderManuscript(ledger, cited?.text ?? resolved, {
    ...(options.libraryRoot ? { libraryRoot: options.libraryRoot } : {}),
  });
  // What a reference could not say is said once: its citation is then no source either.
  const said = new Set((cited?.problems ?? []).map(({ placeholder }) => placeholder));
  const all = [...problems, ...render.problems.filter((one) => !said.has(one.placeholder))];

  mkdirSync(options.outDir, { recursive: true });
  for (const c of copies) {
    mkdirSync(join(options.outDir, "figures"), { recursive: true });
    copyFileSync(c.from, join(options.outDir, c.to));
  }
  writeFileSync(join(options.outDir, "manuscript.md"), render.output);
  if (options.libraryRoot && render.citations.length > 0) {
    writeFileSync(
      join(options.outDir, "refs.bib"),
      generateBib(options.libraryRoot, render.citations).bib,
    );
  }
  writeFileSync(
    join(options.outDir, "build-manifest.json"),
    `${JSON.stringify({ artifacts: used, bindings: render.bindings, citations: render.citations, claims: render.claims, problems: all }, null, 2)}\n`,
  );
  return { ok: all.length === 0, output: render.output, problems: all, render };
}

export function pandocArgs(job: PandocJob): string[] {
  return [
    job.input,
    "--citeproc",
    ...(job.bib ? ["--bibliography", job.bib] : []),
    ...(job.csl ? ["--csl", job.csl] : []),
    "-o",
    job.output,
    ...(job.pdfEngine ? ["--pdf-engine", job.pdfEngine] : []),
  ];
}

const spawnPandoc: Runner = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn("pandoc", [...args], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });

/** Pandoc is invoked as a separate process (GPL boundary, §16.4). A failure is never a built file. */
export async function renderWithPandoc(
  job: PandocJob,
  run: Runner = spawnPandoc,
): Promise<PandocResult> {
  try {
    const r = await run(pandocArgs(job));
    return r.code === 0 ? { ok: true } : { ok: false, reason: "pandoc_failed", stderr: r.stderr };
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT")
      return { ok: false, reason: "pandoc_unavailable" };
    return { ok: false, reason: "pandoc_failed", stderr: String(error) };
  }
}

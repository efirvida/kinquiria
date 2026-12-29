/**
 * What the runs that made the panels of a figure say (ADR-0088): the code and the text it printed, for the cell of a notebook, and
 * the code for a script. It is what the caption and the alternative text are proposed from, and a sentence with a number that is
 * not in it does not pass.
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { type NbOutput, parseNotebook, sourceText } from "./ipynb.js";
import { type ArtifactRecord, keepable, listArtifacts } from "./notebook-notes.js";
import { madeIn } from "./own-results.js";
import { confineToProject } from "./project-path.js";
import type { ScriptRunRecord } from "./scripts.js";

/** The most that is told of the code of a panel, and of what it printed. */
const MOST = { code: 16_000, output: 8_000 } as const;

export interface PanelRun {
  /** "fatigue-sn-fit.ipynb, cell 5" */
  readonly from: string;
  readonly code: string;
  readonly output: string;
}

const cut = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most)}\n[cut here]`;

/** The text an output prints; a picture or an error says nothing of what the figure shows. */
const printed = (output: NbOutput): string => {
  const kept = keepable(output);
  return kept?.mime === "text/plain" || kept?.mime === "text/csv"
    ? kept.bytes.toString("utf8")
    : "";
};

const textOf = (projectDir: string, path: string): Promise<string> =>
  readFile(confineToProject(projectDir, path, "visible").target, "utf8");

async function cellRun(
  projectDir: string,
  source: Extract<ArtifactRecord["source"], { notebook: string }>,
): Promise<Omit<PanelRun, "from"> | undefined> {
  const { cells } = parseNotebook(await textOf(projectDir, source.notebook));
  const cell =
    source.cellId === undefined
      ? cells[source.cellIndex]
      : cells.find((one) => one.id === source.cellId);
  if (cell?.cell_type !== "code") return undefined;
  // A cell that ran again since is not the run that made the picture.
  if (source.executionCount !== undefined && cell.execution_count !== source.executionCount)
    return undefined;
  return { code: sourceText(cell), output: cell.outputs.map(printed).join("\n").trim() };
}

async function scriptRun(
  projectDir: string,
  { script, run }: { readonly script?: string; readonly run?: number },
): Promise<Omit<PanelRun, "from"> | undefined> {
  if (script === undefined || run === undefined) return undefined;
  const record = (await readFile(layoutPath(projectDir, "scriptRuns"), "utf8"))
    .split("\n")
    .flatMap((line) => {
      try {
        const one = JSON.parse(line) as ScriptRunRecord;
        return one.run === run && one.path === script ? [one] : [];
      } catch {
        return [];
      }
    })
    .at(-1);
  if (record === undefined) return undefined;
  const { target } = confineToProject(projectDir, script, "visible");
  const bytes = await readFile(target);
  // The file as it ran, and no other.
  if (contentHash(bytes) !== record.source) return undefined;
  const lines = bytes.toString("utf8").split("\n");
  return {
    code: lines.slice((record.from ?? 1) - 1, record.to ?? lines.length).join("\n"),
    output: "",
  };
}

/** The run that made the picture with these bytes, when the project kept it and still has its code. */
export async function runOf(projectDir: string, hash: string): Promise<PanelRun | undefined> {
  // A copy of a file says nothing of what drew it.
  const kept = listArtifacts(projectDir).find(
    (one) => one.hash === hash && !("file" in one.source),
  );
  if (
    kept === undefined ||
    "chart" in kept.source ||
    "composed" in kept.source ||
    "file" in kept.source ||
    // Its code is on the other computer.
    "there" in kept.source
  )
    return undefined;
  const { source } = kept;
  const run = await ("notebook" in source
    ? cellRun(projectDir, source)
    : scriptRun(projectDir, source)
  ).catch(() => undefined);
  return run === undefined || run.code.trim() === ""
    ? undefined
    : {
        from: madeIn(source) ?? basename(kept.file),
        code: cut(run.code, MOST.code),
        output: cut(run.output, MOST.output),
      };
}

const NUMBER = /(?<![\w.,])[-−]?\d+(?:[.,]\d+)*(?:[eE][-+]?\d+)?/g;
/** "1,200" is 1200 and "0,35" is 0.35: each way it can be read. */
const readings = (text: string): number[] => {
  const plain = text.replace("−", "-");
  return [plain.replace(/,/g, ""), plain.replace(",", ".")].map(Number).filter(Number.isFinite);
};
const decimals = (text: string): number => /[.,](\d+)$/.exec(text)?.[1]?.length ?? 0;

/** Whether a number is in the material, as it is or rounded. */
function isSaid(number: string, said: readonly number[]): boolean {
  const places = decimals(number);
  return readings(number).some((one) =>
    said.some(
      (other) =>
        Math.abs(Math.abs(other) - Math.abs(one)) <=
        0.5 * 10 ** -places * (places === 0 && Number.isInteger(other) ? 0 : 1) + 1e-12,
    ),
  );
}

/** A text without the sentences that have a number the material does not. */
export function onlySaid(
  text: string,
  material: string,
): { readonly text: string; readonly leftOut: number } {
  // A number can be a part of a name in the code: `cycles_1e6`, `B2`.
  const said = (material.match(/\d+(?:[.,]\d+)*(?:[eE][-+]?\d+)?/g) ?? []).flatMap(readings);
  const sentences = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[\p{Lu}(¿¡"“])/u);
  const kept = sentences.filter((one) =>
    (one.match(NUMBER) ?? []).every((number) => isSaid(number, said)),
  );
  return { text: kept.join(" "), leftOut: sentences.length - kept.length };
}

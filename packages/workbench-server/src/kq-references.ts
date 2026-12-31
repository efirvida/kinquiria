/**
 * What the editor's pickers, completion and hover list of the project's references, by type (ADR-0068 decisions 3, 8, 9).
 * Every state and reason is the build's own: figures and tables call the check the build makes (`checkFigure`,
 * `checkTable`), values call `resolveValue` as `\kqvalue` does, passages call `passageName` as `\kqcite` does. Nothing is
 * decided twice, so a row says in the editor what the PDF would say.
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { pdfPageOf, type Reference } from "@kinquiria/core";
import { inputsDefinitions, parseFigure, writeInsertion, writeMacro } from "@kinquiria/formats";
import { listNotes, type NoteLibrary, workspacePath } from "@kinquiria/harness";
import type { Citable } from "./bibliography.js";
import { type Collected, collectCitations, GENERATED_FOLDER } from "./citations-scan.js";
import { recordOf } from "./kq-artifacts.js";
import { passageName } from "./kq-cite.js";
import { checkFigure } from "./kq-figures.js";
import { noteBody, wordsPrinted } from "./kq-notes.js";
import { checkTable } from "./kq-tables.js";
import { listValues } from "./kq-values.js";
import type { Methods } from "./methods.js";
import { isMadeName, listArtifacts } from "./notebook-notes.js";
import { figureOf, type KeptResults, newerResult, oldData } from "./own-results.js";
import { saidOf, sinceThen } from "./own-values.js";
import { listReferences } from "./reference-index.js";

export type ArtifactState = "kept" | "changed" | "missing" | "too_large" | "unsupported";

export interface FigureChoice {
  readonly id: string;
  readonly title: string;
  readonly artifact: string;
  readonly format: string;
  readonly state: ArtifactState;
  readonly insertable: boolean;
  /** Nobody gave it a name: its title says which cell it is of, and is no caption. */
  readonly unnamed?: true;
  readonly notebook?: string;
  readonly cell?: string;
  /** The place of the cell in its notebook when it was kept, from 1: a cell's id says nothing to a person. */
  readonly cellNumber?: number;
  /** When it was kept, as an ISO date. */
  readonly keptAt?: string;
  readonly run?: number;
  /** The figure of several panels it is the picture of (ADR-0088). */
  readonly composed?: string;
  readonly panels?: readonly string[];
  /** The file of the project it is a copy of. */
  readonly file?: string;
  /** What was kept since from the same place, when it is not the same (ADR-0084 decision 5). `id`: it can take its place in a text. */
  readonly newer?: { readonly title: string; readonly id?: string };
  /** The data it was made with that changed since (ADR-0094). */
  readonly oldData?: readonly string[];
  readonly reason?: string;
}

export interface TableChoice extends FigureChoice {
  readonly rows?: number;
  readonly columns?: number;
  /** Read from a figure (ADR-0082): the chart file, the figure in words, and the TeX that says so and cites it. */
  readonly estimate?: { readonly chart: string; readonly from: string; readonly credit: string };
  /** Copied from a table of a paper: the numbers are the authors' own. */
  readonly printed?: { readonly from: string; readonly credit: string };
}

export interface ValueChoice {
  readonly name: string;
  readonly entity: string;
  readonly field: string;
  readonly kind: string;
  readonly state: "admitted" | "drifted";
  readonly insertable: boolean;
  readonly value?: string;
  readonly reason?: string;
  /** Of a number of a kept table: where it is from, and what happened to its table since. */
  readonly own?: OwnValueSaid;
}
type OwnValueSaid = NonNullable<
  Extract<Methods["manuscript.references"]["result"], { type: "value" }>["values"][number]["own"]
>;

export interface PassageChoice {
  readonly id: string;
  readonly quote?: string;
  /** The source in words (first author and year), or the project file's path. */
  readonly source: string;
  readonly state: "page" | "no_page" | "no_key";
  readonly insertable: boolean;
  readonly citeKey?: string;
  readonly page?: number;
  readonly reason?: string;
}

/** The pictures of a figure of several panels, as its file has them now. */
function panelsOf(projectDir: string, path: string): { panels?: string[] } {
  try {
    const figure = parseFigure(readFileSync(workspacePath(projectDir, path), "utf8"));
    return "problem" in figure
      ? {}
      : { panels: figure.rows.flatMap(({ panels }) => panels.map((panel) => panel.path)) };
  } catch {
    // It was moved or deleted: what it was made of is not known.
    return {};
  }
}

const where = async (
  projectDir: string,
  reference: Reference & { type: "figure" | "table" },
  state: ArtifactState,
) => {
  // The other states are of a file that is not there, or that is not one of the project's.
  const sidecar =
    state === "kept" || state === "changed"
      ? await recordOf(projectDir, reference.anchor.artifact)
      : undefined;
  const at = (sidecar?.source as { cellIndex?: unknown } | undefined)?.cellIndex;
  return {
    ...(reference.anchor.notebook === undefined ? {} : { notebook: reference.anchor.notebook }),
    ...(reference.anchor.cell === undefined ? {} : { cell: reference.anchor.cell }),
    ...(typeof sidecar?.createdAt === "string" ? { keptAt: sidecar.createdAt } : {}),
    ...(Number.isInteger(at) ? { cellNumber: (at as number) + 1 } : {}),
    ...(reference.anchor.run === undefined ? {} : { run: reference.anchor.run }),
    ...(reference.anchor.composed === undefined
      ? {}
      : {
          composed: reference.anchor.composed,
          ...panelsOf(projectDir, reference.anchor.composed),
        }),
    ...(reference.anchor.file === undefined ? {} : { file: reference.anchor.file }),
  };
};

const keptOf = (projectDir: string): KeptResults => ({
  references: listReferences(projectDir),
  records: listArtifacts(projectDir),
});
/** What happened to it since: it was kept again and is another, or the data it was made with changed. */
const sinceOf = (projectDir: string, artifact: string, kept: KeptResults) => {
  const newer = newerResult(projectDir, artifact, kept);
  const old = oldData(projectDir, artifact, kept);
  return {
    ...(newer === undefined
      ? {}
      : { newer: { title: newer.title, ...(newer.id === undefined ? {} : { id: newer.id }) } }),
    ...(old === undefined ? {} : { oldData: [...old.paths] }),
  };
};

/** What it is called, and whether nobody called it so: a cell's output that was kept with the name it was offered. */
const titleOf = ({ title, anchor }: Reference & { type: "figure" | "table" }) => ({
  title: title ?? basename(anchor.artifact),
  ...(title === undefined || isMadeName(title) ? { unnamed: true as const } : {}),
});

const format = (artifact: string) => extname(artifact).slice(1).toLowerCase();

export async function figureChoices(projectDir: string): Promise<FigureChoice[]> {
  const out: FigureChoice[] = [];
  const kept = keptOf(projectDir);
  for (const reference of kept.references) {
    if (reference.type !== "figure") continue;
    const checked = await checkFigure(projectDir, reference.anchor);
    out.push({
      id: reference.id,
      ...titleOf(reference),
      artifact: reference.anchor.artifact,
      format: format(reference.anchor.artifact),
      state: checked.ok ? "kept" : checked.code,
      insertable: checked.ok,
      ...(await where(projectDir, reference, checked.ok ? "kept" : checked.code)),
      ...sinceOf(projectDir, reference.anchor.artifact, kept),
      ...(checked.ok ? {} : { reason: checked.reason }),
    });
  }
  return out;
}

export async function tableChoices(projectDir: string, citable?: Citable): Promise<TableChoice[]> {
  const out: TableChoice[] = [];
  const kept = keptOf(projectDir);
  for (const reference of kept.references) {
    if (reference.type !== "table") continue;
    const checked = await checkTable(projectDir, reference.anchor);
    const { artifact, chart } = reference.anchor;
    const read = await figureOf(projectDir, artifact, citable);
    out.push({
      ...(read === undefined
        ? {}
        : chart === undefined
          ? { printed: read }
          : { estimate: { chart, ...read } }),
      id: reference.id,
      ...titleOf(reference),
      artifact: reference.anchor.artifact,
      format: format(reference.anchor.artifact),
      state: checked.ok ? "kept" : checked.code,
      insertable: checked.ok,
      ...(await where(projectDir, reference, checked.ok ? "kept" : checked.code)),
      ...sinceOf(projectDir, reference.anchor.artifact, kept),
      ...(checked.rows === undefined ? {} : { rows: checked.rows, columns: checked.columns }),
      ...(checked.ok ? {} : { reason: checked.reason }),
    });
  }
  return out;
}

export async function valueChoices(
  projectDir: string,
  roots: () => readonly string[],
  citable?: Citable,
): Promise<ValueChoice[]> {
  const listed = await listValues(roots);
  // Its number and its uncertainty are two values of one record.
  const said = new Map<string, OwnValueSaid>();
  let kept: KeptResults | undefined;
  for (const { entity, own } of listed)
    if (own !== undefined && !said.has(entity)) {
      kept ??= keptOf(projectDir);
      said.set(entity, {
        ...(await saidOf(projectDir, own, citable, kept.references)),
        ...(await sinceThen(projectDir, own, kept)),
      });
    }
  return listed.map((one) => ({
    ...(said.has(one.entity) && one.ok ? { own: said.get(one.entity) as OwnValueSaid } : {}),
    name: `${one.entity}/${one.field}`,
    entity: one.entity,
    field: one.field,
    kind: one.kind,
    state: one.ok ? "admitted" : "drifted",
    insertable: one.ok,
    ...(one.value === undefined ? {} : { value: one.value }),
    ...(one.reason === undefined ? {} : { reason: one.reason }),
  }));
}

export function passageChoices(
  projectDir: string,
  citable: Citable | undefined,
  libraries: readonly NoteLibrary[] = [],
): PassageChoice[] {
  const out: PassageChoice[] = [];
  for (const reference of listReferences(projectDir, libraries)) {
    if (reference.type !== "source-passage") continue;
    const quote = reference.anchor.locator.selectors.find((s) => s.type === "TextQuoteSelector");
    const source = reference.anchor.target.file ?? reference.anchor.target.source ?? "";
    const named =
      citable === undefined
        ? ({
            ok: false,
            reason: "the source of the passage is not in the project's libraries",
          } as const)
        : passageName(reference, citable);
    const page = pdfPageOf(reference.anchor.locator.selectors);
    out.push({
      id: reference.id,
      ...(quote?.type === "TextQuoteSelector" ? { quote: quote.exact } : {}),
      source: citable?.labels?.get(source) ?? source,
      state: !named.ok ? "no_key" : page === undefined ? "no_page" : "page",
      insertable: named.ok,
      ...(named.ok ? { citeKey: named.name } : { reason: named.reason }),
      ...(page === undefined ? {} : { page }),
    });
  }
  return out;
}

export interface NoteChoice {
  readonly id: string;
  readonly title: string;
  readonly by: "person" | "agent";
  readonly insertable: boolean;
  /** What is printed, a paragraph after another. */
  readonly words?: readonly string[];
  readonly reason?: string;
}

/** What `\\kqnote` takes, with the reason the build would give for one it cannot print. */
export function noteChoices(
  projectDir: string,
  libraries: readonly NoteLibrary[] = [],
): NoteChoice[] {
  return listNotes(projectDir, libraries).flatMap(({ reference, body }) => {
    const printed = wordsPrinted(reference, body);
    if (printed === undefined && reference.type !== "answer") return [];
    // A note in the margin of a manuscript is about its text, and is not to be printed in it.
    if (reference.type === "file" && /\.tex$/i.test(reference.anchor.path)) return [];
    const checked = noteBody(reference, body, (text) => text);
    return [
      {
        id: reference.id,
        title: reference.title ?? reference.id,
        by: reference.type === "answer" ? "agent" : "person",
        insertable: checked.ok,
        ...(checked.ok
          ? {
              words:
                reference.type === "answer"
                  ? [reference.anchor.quote?.exact ?? ""]
                  : [printed?.quote, ...(printed?.own ?? []), printed?.url].filter(
                      (one) => one !== undefined,
                    ),
            }
          : { reason: checked.reason }),
      },
    ];
  });
}

/**
 * Whether the manuscript uses a `kq` macro without the line that inputs the definitions, by the scan the build makes
 * (`collectCitations`: the manuscript and the files it brings in). `own` is whether the file itself inputs them.
 */
export async function definitionsState(
  projectDir: string,
  manuscript: string,
): Promise<{ uses: string[]; inputs: boolean; own: boolean }> {
  const found: Collected = await collectCitations(projectDir, manuscript);
  const own = inputsDefinitions(await readFile(manuscript, "utf8"));
  return {
    own,
    uses: [...new Set(found.macros.map((use) => use.macro))],
    inputs: found.inputs.some(
      (name) => name.replace(/^\.\//, "") === `${GENERATED_FOLDER}/references.tex`,
    ),
  };
}

/** The rows of a list as the agent gets them: what each is, and the exact text that puts it in, or why it cannot go in. */
export function insertable(result: Methods["manuscript.references"]["result"]): readonly {
  readonly id: string;
  readonly title: string;
  readonly from?: string;
  readonly text?: string;
  readonly cannot?: string;
}[] {
  const row = (
    { id, insertable: goes, reason }: { id: string; insertable: boolean; reason?: string },
    title: string,
    from: string | undefined,
    text: string,
  ) => ({
    id,
    title,
    ...(from === undefined || from === "" ? {} : { from }),
    ...(goes ? { text } : { cannot: reason ?? "it cannot go in" }),
  });
  const placeOf = (one: FigureChoice) => one.file ?? one.notebook ?? one.composed;
  switch (result.type) {
    case "figure":
      return result.figures.map((one) =>
        row(one, one.title, placeOf(one), writeInsertion({ kind: "figure", id: one.id })),
      );
    case "table":
      return result.tables.map((one) => {
        const read = one.estimate ?? one.printed;
        const credit = read?.credit;
        return row(
          one,
          one.title,
          read?.from ?? placeOf(one),
          writeInsertion({
            kind: "table",
            id: one.id,
            ...(credit === undefined ? {} : { credit }),
          }),
        );
      });
    case "passage":
      return result.passages.map((one) =>
        row(
          one,
          one.quote ?? one.id,
          one.page === undefined ? one.source : `${one.source}, p. ${one.page}`,
          writeInsertion({ kind: "passage", id: one.id }),
        ),
      );
    case "note":
      return result.notes.map((one) =>
        row(one, one.title, undefined, writeMacro("kqnote", one.id)),
      );
    case "value":
      return [];
  }
}

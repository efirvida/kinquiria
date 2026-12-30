/**
 * The figures and tables a person kept, as evidence of a claim (ADR-0084): what each is, what made it, and whether the
 * same cell or chart has given a newer one since. The kept file is looked at, never copied and never written.
 */

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { isKeptFile, layoutPath, layoutRelative, type Reference } from "@kinquiria/core";
import { texEscape } from "@kinquiria/formats";
import type { OwnResult } from "@kinquiria/ledger";
import type { Citable } from "./bibliography.js";
import { changedSince } from "./data-read.js";
import { recordOf as sidecarOf } from "./kq-artifacts.js";
import { sourceName } from "./kq-cite.js";
import {
  type ArtifactRecord,
  type FarProvenance,
  farWords,
  listArtifacts,
  type Provenance,
} from "./notebook-notes.js";
import { listReferences } from "./reference-index.js";
import type { ResultsCheck } from "./results-check-methods.js";

export type { OwnResult };

/** The figure or the table of a paper that a kept one was read from, in words and as the TeX that credits it: its source is cited when the project's libraries have it. */
export async function figureOf(
  projectDir: string,
  artifact: string,
  citable: Citable | undefined,
): Promise<{ readonly from: string; readonly credit: string } | undefined> {
  const made = (await sidecarOf(projectDir, artifact))?.source as
    | Record<string, unknown>
    | undefined;
  const said = (key: string): string => {
    const value = made?.[key];
    return typeof value === "string" ? value.trim() : "";
  };
  if (said("figure") === "" && said("chart") === "") return undefined;
  const figure = said("figure") || "a figure";
  const named = citable && said("ref") !== "" ? sourceName(said("ref"), citable) : undefined;
  const work = named?.ok
    ? ` of~\\cite{${named.name}}`
    : said("work") === ""
      ? ""
      : ` of ${texEscape(said("work"))}`;
  return {
    from: [figure, said("work")].filter((part) => part !== "").join(", "),
    credit: `read from ${texEscape(figure)}${work}`,
  };
}

const recordOf = (records: readonly ArtifactRecord[], file: string) =>
  records.find((record) => record.file === basename(file));

/** What made it, in words. `named` says a file: by its name for a person, by its path for the agent, which opens it. */
export function madeIn(
  source: Provenance | undefined,
  named: (path: string) => string = basename,
): string | undefined {
  if (source === undefined) return undefined;
  if ("chart" in source) return [source.figure, source.work].filter(Boolean).join(", ");
  if ("composed" in source) return named(source.composed);
  if ("file" in source)
    return (
      [source.figure, source.work].filter(Boolean).join(", ") ||
      [named(source.file), source.came?.computer, source.came?.number].filter(Boolean).join(", ")
    );
  if ("there" in source) return farWords(source);
  if ("notebook" in source) return `${named(source.notebook)}, cell ${source.cellIndex + 1}`;
  return source.script === undefined ? undefined : named(source.script);
}

/** The notebook a kept file came out of, to open it there; nothing for what a script or a chart made. */
export function notebookOf(projectDir: string, file: string): string | undefined {
  const made = recordOf(listArtifacts(projectDir), file)?.source;
  return made !== undefined && "notebook" in made ? made.notebook : undefined;
}

/** A result by its reference. `source` is the qualified reference of the work it was read from. */
export function ownResult(projectDir: string, id: string): OwnResult | undefined {
  const reference = listReferences(projectDir).find((one) => one.id === id);
  if (reference?.type !== "figure" && reference?.type !== "table") return undefined;
  const { artifact, hash, chart } = reference.anchor;
  const made = recordOf(listArtifacts(projectDir), artifact)?.source;
  const from = madeIn(made);
  return {
    id,
    title: reference.title ?? basename(artifact),
    type: reference.type,
    file: artifact,
    byteHash: hash,
    ...(from === undefined || from === "" ? {} : { from }),
    ...(chart === undefined ? {} : { estimate: true as const }),
    ...(made !== undefined && ("chart" in made || "file" in made) && made.ref !== undefined
      ? { source: made.ref }
      : {}),
  };
}

/** When a file was kept. */
export const keptAt = (projectDir: string, file: string): string | undefined =>
  recordOf(listArtifacts(projectDir), file)?.createdAt;

type InCell = Pick<FarProvenance, "output" | "cellIndex" | "cellId">;
const sameCell = (a: InCell, b: InCell): boolean =>
  a.output === b.output &&
  (a.cellId === undefined ? a.cellIndex === b.cellIndex : a.cellId === b.cellId);
/** The same output of the same cell, or the same chart. What a script draws has no place that says it is the same. */
function sameOrigin(a: Provenance, b: Provenance): boolean {
  if ("chart" in a) return "chart" in b && a.chart === b.chart;
  if ("composed" in a) return "composed" in b && a.composed === b.composed;
  if ("file" in a) return "file" in b && a.file === b.file;
  if ("there" in a)
    return (
      "there" in b &&
      a.cellIndex !== undefined &&
      a.there.computer === b.there.computer &&
      a.there.folder === b.there.folder &&
      a.there.path === b.there.path &&
      sameCell(a, b)
    );
  if (!("notebook" in a) || !("notebook" in b) || a.notebook !== b.notebook) return false;
  return sameCell(a, b);
}

export interface NewerResult {
  /** The reference that names it, when it has one: what a text would name instead. */
  readonly id?: string;
  readonly title: string;
  readonly artifact: string;
  readonly hash: string;
  /** When it was kept. */
  readonly keptAt: string;
}

/** What the project keeps, read once by who asks about many. */
export interface KeptResults {
  readonly references: readonly Reference[];
  readonly records: readonly ArtifactRecord[];
}

/** The files a kept result was made with that are others now, and when the last of them changed. */
export interface OldData {
  readonly paths: readonly string[];
  readonly at: string;
}

/** The kept results that came out the same from the data of now, in the last check of them all, and when it began. */
function cameOutSame(projectDir: string): { readonly at: string; has(file: string): boolean } {
  const none = { at: "", has: () => false };
  try {
    const { at, analyses } = JSON.parse(
      readFileSync(layoutPath(projectDir, "resultsCheck", "check.json"), "utf8"),
    ) as ResultsCheck;
    const same = new Set(
      analyses.flatMap(({ results }) =>
        results.flatMap(({ outcome, path }) => (outcome === "same" ? [basename(path)] : [])),
      ),
    );
    return { at, has: (file) => same.has(file) };
  } catch {
    return none;
  }
}

/**
 * Whether a kept result was made with data that changed since (ADR-0094). One with a newer one has that said instead; one that
 * was kept again and was the same, or came out the same when it all ran again, is what the data of now give.
 */
export function oldData(projectDir: string, file: string, kept?: KeptResults): OldData | undefined {
  const records = kept?.records ?? listArtifacts(projectDir);
  const mine = recordOf(records, file);
  if (mine === undefined || newerResult(projectDir, file, { records, references: [] }))
    return undefined;
  const last =
    records
      .filter((one) => one.hash === mine.hash && sameOrigin(mine.source, one.source))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .at(-1) ?? mine;
  const changed = new Map<string, string>();
  const add = (path: string, at: string | undefined) => {
    if (at !== undefined) changed.set(path, at);
  };
  for (const read of last.data ?? []) add(read.path, changedSince(projectDir, read));
  if ("composed" in last.source)
    for (const { path, hash } of last.source.panels)
      if (isKeptFile(path)) {
        const behind =
          "composed" in (recordOf(records, path)?.source ?? {})
            ? undefined
            : oldData(projectDir, path, { records, references: [] });
        for (const one of behind?.paths ?? []) add(one, behind?.at);
      } else add(path, changedSince(projectDir, { path, hash }));
  if (changed.size === 0) return undefined;
  const at = [...changed.values()].sort().at(-1) as string;
  const again = cameOutSame(projectDir);
  return again.at > at && again.has(mine.file) ? undefined : { paths: [...changed.keys()], at };
}

/** What was kept last from the same place after this file, when it is not the same (ADR-0084 decision 5). */
export function newerResult(
  projectDir: string,
  file: string,
  kept?: KeptResults,
): NewerResult | undefined {
  const records = kept?.records ?? listArtifacts(projectDir);
  const mine = recordOf(records, file);
  if (mine === undefined) return undefined;
  const later = records
    .filter((one) => one.createdAt > mine.createdAt && sameOrigin(mine.source, one.source))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);
  // The one kept last counts: a result that came back to what it was has nothing newer.
  if (later === undefined || later.hash === mine.hash) return undefined;
  const path = `${layoutRelative("keptOutputs")}/${later.file}`;
  const named = (kept?.references ?? listReferences(projectDir)).find(
    (one) => (one.type === "figure" || one.type === "table") && one.anchor.artifact === path,
  );
  return {
    ...(named === undefined ? {} : { id: named.id }),
    title: named?.title ?? later.name,
    artifact: path,
    hash: later.hash,
    keptAt: later.createdAt,
  };
}

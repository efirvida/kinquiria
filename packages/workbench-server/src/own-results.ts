/**
 * The figures and tables a person kept, as evidence of a claim (ADR-0084): what each is, what made it, and whether the
 * same cell or chart has given a newer one since. The kept file is looked at, never copied and never written.
 */
import { basename } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import type { OwnResult } from "@kinquiria/ledger";
import { listArtifacts, type Provenance } from "./notebook-notes.js";
import { listReferences } from "./reference-index.js";

export type { OwnResult };

const recordOf = (projectDir: string, file: string) =>
  listArtifacts(projectDir).find((record) => record.file === basename(file));

function madeIn(source: Provenance | undefined): string | undefined {
  if (source === undefined) return undefined;
  if ("chart" in source) return [source.figure, source.work].filter(Boolean).join(", ");
  if ("notebook" in source) return `${basename(source.notebook)}, cell ${source.cellIndex + 1}`;
  return source.script === undefined ? undefined : basename(source.script);
}

/** A result by its reference. `source` is the qualified reference of the work it was read from. */
export function ownResult(projectDir: string, id: string): OwnResult | undefined {
  const reference = listReferences(projectDir).find((one) => one.id === id);
  if (reference?.type !== "figure" && reference?.type !== "table") return undefined;
  const { artifact, hash, chart } = reference.anchor;
  const made = recordOf(projectDir, artifact)?.source;
  const from = madeIn(made);
  return {
    id,
    title: reference.title ?? basename(artifact),
    type: reference.type,
    file: artifact,
    byteHash: hash,
    ...(from === undefined || from === "" ? {} : { from }),
    ...(chart === undefined ? {} : { estimate: true as const }),
    ...(made !== undefined && "chart" in made && made.ref !== undefined
      ? { source: made.ref }
      : {}),
  };
}

/** The same output of the same cell, or the same chart. What a script draws has no place that says it is the same. */
function sameOrigin(a: Provenance, b: Provenance): boolean {
  if ("chart" in a) return "chart" in b && a.chart === b.chart;
  if (!("notebook" in a) || !("notebook" in b) || a.notebook !== b.notebook) return false;
  if (a.output !== b.output) return false;
  return a.cellId === undefined ? a.cellIndex === b.cellIndex : a.cellId === b.cellId;
}

/** The title of what was kept from the same place after this file, when it is not the same (ADR-0084 decision 5). */
export function newerThan(projectDir: string, file: string): string | undefined {
  const mine = recordOf(projectDir, file);
  if (mine === undefined) return undefined;
  const later = listArtifacts(projectDir)
    .filter(
      (one) =>
        one.createdAt > mine.createdAt &&
        one.hash !== mine.hash &&
        sameOrigin(mine.source, one.source),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);
  if (later === undefined) return undefined;
  const path = `${layoutRelative("keptOutputs")}/${later.file}`;
  const named = listReferences(projectDir).find(
    (one) => (one.type === "figure" || one.type === "table") && one.anchor.artifact === path,
  );
  return named?.title ?? later.name;
}

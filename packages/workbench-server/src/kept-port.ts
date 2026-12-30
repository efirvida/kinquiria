/** What the agent reads of the figures and tables the person kept: the same records the pages and the claims name. */
import type { Reference } from "@kinquiria/core";
import type { KeptPort, KeptResult } from "@kinquiria/harness";
import { refusal } from "./errors.js";
import { readKept } from "./kq-artifacts.js";
import { readTable } from "./kq-tables.js";
import { listArtifacts } from "./notebook-notes.js";
import { type KeptResults, madeIn, newerResult, oldData } from "./own-results.js";
import { listReferences } from "./reference-index.js";

type Kept = Extract<Reference, { type: "figure" | "table" }>;

/** What a model is given of a table at once. */
const MOST_ROWS = 200;
const MOST_CHARS = 20_000;

const PROBLEMS = {
  missing: "its file is missing",
  too_large: "its file is too large to read",
  changed: "its file changed since it was kept, so it does not hold what was kept",
  unsupported: "its file cannot be read as a table",
} as const;

const inCsv = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);

export function createKeptPort(projectDir: string): KeptPort {
  const now = (): KeptResults => ({
    references: listReferences(projectDir),
    records: listArtifacts(projectDir),
  });
  const keptOf = ({ references }: KeptResults) =>
    references.filter((one): one is Kept => one.type === "figure" || one.type === "table");

  async function told(reference: Kept, kept: KeptResults): Promise<KeptResult> {
    const { artifact, hash } = reference.anchor;
    const file = artifact.slice(artifact.lastIndexOf("/") + 1);
    const record = kept.records.find((one) => one.file === file);
    const madeBy = madeIn(record?.source, (path) => path);
    const read = await readKept(projectDir, artifact, hash, Number.POSITIVE_INFINITY);
    const newer = newerResult(projectDir, artifact, kept);
    const old = oldData(projectDir, artifact, kept);
    return {
      id: reference.id,
      title: reference.title ?? file,
      type: reference.type,
      ...(madeBy === undefined || madeBy === "" ? {} : { madeBy }),
      keptAt: record?.createdAt ?? reference.created,
      ...(read.ok ? {} : { problem: PROBLEMS[read.code] }),
      ...(old === undefined ? {} : { dataChanged: old.paths }),
      ...(newer === undefined
        ? {}
        : {
            newer: {
              ...(newer.id === undefined ? {} : { id: newer.id }),
              title: newer.title,
              keptAt: newer.keptAt,
            },
          }),
    };
  }

  return {
    async list() {
      const kept = now();
      const all = await Promise.all(keptOf(kept).map((one) => told(one, kept)));
      return all.sort((a, b) => a.keptAt.localeCompare(b.keptAt));
    },
    async read(id) {
      const kept = now();
      const reference = keptOf(kept).find((one) => one.id === id);
      if (reference === undefined)
        throw refusal("not_found", "There is no kept figure or table {id}.", { id });
      const result = await told(reference, kept);
      if (reference.type === "figure" || result.problem !== undefined) return result;
      const table = await readTable(projectDir, reference.anchor);
      if (!table.ok) return { ...result, problem: PROBLEMS[table.code] };
      const lines: string[] = [];
      let left = MOST_CHARS;
      for (const record of table.records.slice(0, MOST_ROWS + 1)) {
        const line = record.map(inCsv).join(",");
        left -= line.length + 1;
        if (left < 0) break;
        lines.push(line);
      }
      const rows = table.records.length - 1;
      const rowsShown = Math.max(0, lines.length - 1);
      return {
        ...result,
        csv: lines.join("\n"),
        rows,
        ...(rowsShown < rows ? { rowsShown } : {}),
      };
    },
  };
}

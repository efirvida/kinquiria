/** pandas writes the name of the index on a row of its own under the header: it is the name of the first column. */
function plain(records: readonly (readonly string[])[]): readonly (readonly string[])[] {
  const [header, index, ...rows] = records;
  if (header === undefined || index === undefined) return records;
  const [name = "", ...others] = index;
  return header[0] === "" && name !== "" && others.every((cell) => cell === "")
    ? [[name, ...header.slice(1)], ...rows]
    : records;
}

/** A kept figure or table, read for the card that draws it (ADR-0091 decision 5): the record itself, never what was said of it. */
import { type ComparedRow, compareTables, numberColumns } from "@kinquiria/formats";
import { refusal } from "./errors.js";
import { readKept } from "./kq-artifacts.js";
import { readTable } from "./kq-tables.js";
import type { Methods } from "./methods.js";
import { listArtifacts } from "./notebook-notes.js";
import { listReferences } from "./reference-index.js";

type Card = Methods["results.card"]["result"];

const MOST_ROWS = 200;

export async function resultCard(
  projectDir: string,
  { id, newer }: Methods["results.card"]["params"],
): Promise<Card> {
  const references = listReferences(projectDir);
  const records = listArtifacts(projectDir);
  const find = (wanted: string) => {
    const reference = references.find((one) => one.id === wanted);
    if (reference?.type !== "figure" && reference?.type !== "table")
      throw refusal("not_found", "There is no kept figure or table {id}.", { id: wanted });
    const { artifact, hash } = reference.anchor;
    const file = artifact.slice(artifact.lastIndexOf("/") + 1);
    return {
      type: reference.type,
      anchor: { artifact, hash },
      said: {
        id: wanted,
        title: reference.title ?? file,
        path: artifact,
        keptAt: records.find((one) => one.file === file)?.createdAt ?? reference.created,
      },
    };
  };
  const first = find(id);
  const second = newer === undefined ? undefined : find(newer);
  if (second !== undefined && (first.type !== "table" || second.type !== "table"))
    throw refusal("invalid_params", "Only two tables are compared.");
  const card = {
    type: first.type,
    result: first.said,
    ...(second === undefined ? {} : { newer: second.said }),
  };
  if (first.type === "figure") {
    const { artifact, hash } = first.anchor;
    const read = await readKept(projectDir, artifact, hash, Number.POSITIVE_INFINITY);
    return read.ok ? card : { ...card, problem: read.code };
  }
  const [older, now] = await Promise.all([
    second === undefined ? undefined : readTable(projectDir, first.anchor),
    readTable(projectDir, (second ?? first).anchor),
  ]);
  if (!now.ok) return { ...card, problem: now.code };
  if (older?.ok === false) return { ...card, problem: older.code };
  const compared =
    older === undefined ? undefined : compareTables(plain(older.records), plain(now.records));
  const cells = plain(now.records);
  const [header = [], ...body] = cells;
  const rows: readonly ComparedRow[] =
    compared?.rows ??
    body.map((row) => ({ cells: header.map((_, at) => ({ text: row[at] ?? "" })) }));
  // Of a long comparison, what a person looks for is what changed.
  const changed = ({ cells, only }: ComparedRow) =>
    only !== undefined || cells.some(({ was }) => was !== undefined);
  const shown = compared !== undefined && rows.length > MOST_ROWS ? rows.filter(changed) : rows;
  return {
    ...card,
    table: {
      header: [...header],
      numbers: numberColumns(cells),
      rows: shown.slice(0, MOST_ROWS).map(({ cells, only }) => ({
        cells: cells.map((cell) => ({ ...cell })),
        ...(only === undefined ? {} : { only }),
      })),
      total: rows.length,
      ...(compared === undefined
        ? {}
        : { compared: { values: compared.values, changed: compared.changed } }),
    },
    ...(older !== undefined && compared === undefined ? { apart: true as const } : {}),
  };
}

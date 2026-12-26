/** The decisions and the values of a systematic review as CSV files, for another program (ADR-0019). */
import {
  excludedFor,
  type JudgmentRecord,
  outcomeOf,
  type Stage,
  shownCell,
  standing,
} from "@kinquiria/harness";
import type { ReviewMaterial } from "./systematic.js";

export function reviewCsv({
  protocol,
  works,
  readInFull,
  abstract: first,
  full: second,
  cells,
  workOf,
}: ReviewMaterial): { readonly decisions: string; readonly values: string } {
  const csv = (rows: readonly (readonly (string | number | undefined)[])[]) =>
    `${rows.map((row) => row.map((cell) => (/[",\n]/.test(String(cell ?? "")) ? `"${String(cell ?? "").replaceAll('"', '""')}"` : String(cell ?? ""))).join(",")).join("\n")}\n`;
  const line = (stage: Stage, record: JudgmentRecord | undefined) => {
    const where = standing(record);
    const final = record?.settled ?? record?.person;
    return [
      where === "todo" ? "not decided" : where === "conflict" ? "disagreement" : where,
      where === "exclude" ? excludedFor(record) : "",
      record?.person?.quote ?? "",
      stage === "full" ? (record?.person?.page ?? "") : "",
      record?.settled?.reason ?? "",
      record?.agent === undefined ? "" : outcomeOf(record.agent.verdict),
      final?.ts ?? "",
      record?.person?.version ?? "",
    ];
  };
  const decisionsCsv = csv([
    [
      "stage",
      "title",
      "authors",
      "year",
      "doi",
      "decision",
      "reason to exclude",
      "sentence",
      "page",
      "why it was settled",
      "agent",
      "decided",
      "protocol version",
    ],
    ...(["abstract", "full"] as const).flatMap((stage) =>
      (stage === "abstract" ? works : readInFull).map((key) => {
        const work = workOf(key);
        return [
          stage === "abstract" ? "title and abstract" : "full text",
          work?.title,
          (work?.authors ?? []).join("; "),
          work?.year,
          work?.doi,
          ...line(stage, (stage === "abstract" ? first : second).get(key)),
        ];
      }),
    ),
  ]);
  const included = works.filter((key) => standing(second.get(key)) === "include");
  const valuesCsv = csv([
    [
      "title",
      "authors",
      "year",
      "doi",
      ...protocol.fields.flatMap(({ name }) => [
        name,
        `${name}: state`,
        `${name}: sentence`,
        `${name}: page`,
      ]),
    ],
    ...included.map((key) => {
      const work = workOf(key);
      return [
        work?.title,
        (work?.authors ?? []).join("; "),
        work?.year,
        work?.doi,
        ...protocol.fields.flatMap(({ id: field }) => {
          const cell = shownCell(cells.get(key)?.cells[field]);
          return cell === undefined
            ? ["", "not read", "", ""]
            : [
                cell.value ?? "",
                {
                  proposed: "suggested, not confirmed",
                  confirmed: "confirmed",
                  changed: "changed by a person",
                  none: "not reported",
                  invalid: "sentence not found",
                }[cell.shown],
                cell.quote ?? "",
                cell.page ?? "",
              ];
        }),
      ];
    }),
  ]);
  return { decisions: decisionsCsv, values: valuesCsv };
}

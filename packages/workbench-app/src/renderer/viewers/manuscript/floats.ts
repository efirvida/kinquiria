import { NO_NAMES, piecesOf, texEscape } from "@kinquiria/formats";
import { baseName, dirName } from "../../ui/paths.ts";
import type { KeptChoice } from "./references.ts";
import type { Structure } from "./useManuscript.ts";

export interface FloatRow {
  readonly kind: "figure" | "table";
  readonly number?: string | undefined;
  /** Its caption, or what it draws when it has none; empty when neither is known. */
  readonly title: string;
  readonly file: string;
  readonly line: number;
  /** What it draws that the project keeps. */
  readonly kept: readonly KeptChoice[];
  /** The ids it names that the project does not have. */
  readonly unknown: readonly string[];
}
export interface Floats {
  readonly rows: readonly FloatRow[];
  /** What the project keeps and no figure or table of the manuscript draws. */
  readonly left: readonly { readonly kind: "figure" | "table"; readonly choice: KeptChoice }[];
}

const plain = (tex: string): string =>
  piecesOf(tex, 0, tex.length, NO_NAMES)
    .map(({ show }) => show)
    .join("")
    .replace(/\s+/g, " ")
    .trim();

const bare = (path: string): string => path.replace(/\.[A-Za-z]+$/, "").toLowerCase();

/** The figures and the tables of a manuscript in their order, each with what the project keeps of it, and what is left out of it. */
export function floatsOf(
  structure: Pick<Structure, "root" | "floats" | "uses">,
  figures: readonly KeptChoice[],
  tables: readonly KeptChoice[],
): Floats {
  const all = new Map([...figures, ...tables].map((one) => [one.id, one]));
  const folder = dirName(structure.root);
  /** A picture is named from the folder of the manuscript, often with no extension. */
  const isAt = (written: string, path: string | undefined) =>
    path !== undefined &&
    [written, folder === "" ? written : `${folder}/${written}`].some(
      (one) => bare(one.replace(/^\.\//, "")) === bare(path),
    );
  const drawnBy = (written: string) =>
    [...all.values()].filter((one) => isAt(written, one.file) || isAt(written, one.artifact));

  /** A caption that takes the title the project keeps says that title. */
  const captionOf = (tex: string): string =>
    tex.replace(/\\kqcaption\{([^}]*)\}/g, (_, id: string) => texEscape(all.get(id)?.title ?? ""));
  const rowOf = (
    float: Pick<Structure["floats"][number], "kind" | "file" | "line" | "kept" | "pictures"> & {
      readonly number?: string;
      readonly caption?: string;
    },
  ): FloatRow => {
    const kept = [
      ...float.kept.flatMap((id) => all.get(id) ?? []),
      ...float.pictures.flatMap(drawnBy),
    ];
    return {
      kind: float.kind,
      number: float.number,
      title:
        plain(captionOf(float.caption ?? "")) ||
        kept[0]?.title ||
        (float.pictures[0] === undefined ? "" : baseName(float.pictures[0])),
      file: float.file,
      line: float.line,
      kept,
      unknown: float.kept.filter((id) => !all.has(id)),
    };
  };
  const inFloats = new Set(structure.floats.flatMap(({ kept }) => kept));
  // One that is drawn in the middle of the text is in no figure or table of LaTeX: it has no number.
  const loose = structure.uses.flatMap(({ macro, argument, file, line }) =>
    (macro === "kqfigure" || macro === "kqtable") && !inFloats.has(argument)
      ? [
          {
            kind: macro === "kqfigure" ? ("figure" as const) : ("table" as const),
            file,
            line,
            kept: [argument],
            pictures: [],
          },
        ]
      : [],
  );
  const rows = [...structure.floats, ...loose].map(rowOf);

  const drawn = rows.flatMap(({ kept }) => kept);
  const ids = new Set(drawn.map(({ id }) => id));
  // The newer one of a figure of the text is said beside that figure.
  for (const { newer } of drawn) if (newer?.id !== undefined) ids.add(newer.id);
  // A picture that is a part of a figure of the text is in it.
  const parts = new Set(drawn.flatMap(({ panels }) => panels ?? []));
  const isLeft = (one: KeptChoice) =>
    !ids.has(one.id) &&
    // An earlier one, that was kept again since: the last one stands for it.
    one.newer?.id === undefined &&
    !parts.has(one.artifact) &&
    !(one.file !== undefined && parts.has(one.file));
  return {
    rows,
    left: [
      ...figures.filter(isLeft).map((choice) => ({ kind: "figure" as const, choice })),
      ...tables.filter(isLeft).map((choice) => ({ kind: "table" as const, choice })),
    ].sort((a, b) => Number(b.choice.insertable) - Number(a.choice.insertable)),
  };
}

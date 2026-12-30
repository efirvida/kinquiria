import { type LabelUse, labelledText, scanLabels, scanLatex } from "@kinquiria/formats";

/** What a word of the text stands for: a source, a value of the ledger, something the project keeps, or a label. */
export type ObjectKind = "cite" | "value" | "figure" | "table" | "passage" | "ref" | "label";

export interface TextObject {
  readonly kind: ObjectKind;
  /** A key, an id, `<entity>/<field>` or the name of a label. */
  readonly name: string;
  /** Offsets of the name. */
  readonly from: number;
  readonly to: number;
  /** Offsets of the command it is in. */
  readonly start: number;
  readonly end: number;
  /** 1-based. */
  readonly line: number;
}

const MACROS: Readonly<Record<string, ObjectKind>> = {
  kqvalue: "value",
  kqfigure: "figure",
  kqtable: "table",
  kqcite: "passage",
};

/** Every citation, value, reference and label of a text, read by the grammar of the build, in the order they are written. */
export function objectsOf(text: string): {
  readonly objects: readonly TextObject[];
  readonly labels: readonly LabelUse[];
} {
  const { cites, macros } = scanLatex(text);
  const { labels, refs } = scanLabels(text);
  const objects: TextObject[] = [];
  for (const { start, end, line } of cites) {
    let at = text.lastIndexOf("{", end - 1) + 1;
    for (const raw of text.slice(at, end - 1).split(",")) {
      const name = raw.trim();
      const from = at + raw.length - raw.trimStart().length;
      if (name !== "" && name !== "*")
        objects.push({ kind: "cite", name, from, to: from + name.length, start, end, line });
      at += raw.length + 1;
    }
  }
  for (const { macro, argument, argumentStart, argumentEnd, start, end, line } of macros) {
    const kind = MACROS[macro];
    if (kind !== undefined && argument !== "")
      objects.push({
        kind,
        name: argument,
        from: argumentStart,
        to: argumentEnd,
        start,
        end,
        line,
      });
  }
  for (const { name, from, to, line } of refs)
    objects.push({ kind: "ref", name, from, to, start: from, end: to, line });
  for (const { name, from, to, line } of labels)
    objects.push({ kind: "label", name, from, to, start: from, end: to, line });
  return { objects: objects.sort((a, b) => a.from - b.from), labels };
}

/** The object whose name holds `offset`; a value is held by its whole macro, which is drawn as one thing. */
export const objectAt = (objects: readonly TextObject[], offset: number): TextObject | undefined =>
  objects.find((one) =>
    one.kind === "value"
      ? offset >= one.start && offset <= one.end
      : offset >= one.from && offset <= one.to,
  );

/** The reference or label with this name that is nearest to where one was, now that the text may be another. */
export const nearestNamed = (
  objects: readonly TextObject[],
  name: string,
  from: number,
): TextObject | undefined =>
  objects
    .filter((one) => (one.kind === "ref" || one.kind === "label") && one.name === name)
    .sort((a, b) => Math.abs(a.from - from) - Math.abs(b.from - from))[0];

/** The most lines of LaTeX a label is shown with. */
const SHOWN = 14;

/** The LaTeX a label names, as short as it can be shown. */
export function latexOf(text: string, label: string): string | undefined {
  const lines = labelledText(text, label)?.split("\n");
  return lines && (lines.length > SHOWN ? [...lines.slice(0, SHOWN), "…"] : lines).join("\n");
}

import { type LabelUse, scanLabels, scanLatex } from "@kinquiria/formats";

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

/** The most lines of LaTeX a label is shown with. */
const SHOWN = 14;

/** The LaTeX a label names: the environment it is in, or its line. Nothing when the text no longer has the label. */
export function latexOf(text: string, label: string): string | undefined {
  const at = text.indexOf(`\\label{${label}}`);
  if (at < 0) return undefined;
  const open: { name: string; from: number }[] = [];
  let shown: string | undefined;
  for (const found of text.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    const [whole, way, name = ""] = found;
    if (way === "begin") {
      if (found.index > at && open.length === 0) break;
      open.push({ name, from: found.index });
      continue;
    }
    const last = open.pop();
    if (last === undefined || last.name !== name) break;
    if (found.index < at) continue;
    if (last.from < at && name !== "document")
      shown = text.slice(last.from, found.index + whole.length);
    break;
  }
  if (shown === undefined || /^\\begin\{(abstract|appendix|appendices)\}/.test(shown)) {
    const from = text.lastIndexOf("\n", at) + 1;
    const to = text.indexOf("\n", at);
    shown = text.slice(from, to < 0 ? undefined : to).trim();
  }
  const lines = shown.split("\n");
  return lines.length > SHOWN ? [...lines.slice(0, SHOWN), "…"].join("\n") : shown;
}

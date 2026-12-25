/**
 * The prose of a text by kind of section, for the counting of a voice (ADR-0080 decisions 3 and 5): of a LaTeX file, of a
 * Markdown or plain text file, and of a source as the index of its library holds it. What is not prose is left out as far
 * as each form lets it be told: headings, floats, captions, formulas, tables, front matter, references and thanks.
 * No I/O, and nothing here reads meaning.
 */
import {
  argumentsOf,
  bodyOf,
  environmentsOf,
  maskHidden,
  proseOf,
  type Span,
  sectionsOf,
} from "@kinquiria/formats";
import {
  type IndexedSourceText,
  isProseHeading,
  type VoiceSection,
  voiceSectionOf,
} from "@kinquiria/harness";

export type VoicePart = "whole" | VoiceSection;
/** The prose of each part, paragraphs apart by an empty line. A part with no prose is absent. */
export type ProseParts = Partial<Record<VoicePart, string>>;

const gather = () => {
  const held = new Map<VoicePart, string[]>();
  return {
    add(part: VoicePart, text: string) {
      const prose = text.trim();
      if (prose === "") return;
      held.set(part, [...(held.get(part) ?? []), prose]);
    },
    parts(): ProseParts {
      return Object.fromEntries([...held].map(([part, texts]) => [part, texts.join("\n\n")]));
    },
  };
};

const blankOut = (text: string, spans: readonly Span[]): string => {
  let out = text;
  for (const { from, to } of spans)
    out = out.slice(0, from) + out.slice(from, to).replace(/[^\n]/g, " ") + out.slice(to);
  return out;
};

const HEADINGS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph"];
/** Environments whose content is not the prose of the work. */
const NOT_PROSE = [
  "figure",
  "table",
  "tabular",
  "tabularx",
  "longtable",
  "algorithm",
  "lstlisting",
  "thebibliography",
  "tikzpicture",
  "frontmatter",
];
/** Commands whose argument is not a sentence of the text. */
const NOT_SENTENCES = [
  ...HEADINGS,
  "caption",
  "title",
  "author",
  "date",
  "affiliation",
  "address",
  "email",
  "keywords",
  "thanks",
];

/** A LaTeX file: its sections are those of the highest level it has, each with what is under it. */
export function proseOfLatex(tex: string): ProseParts {
  const visible = maskHidden(tex);
  const body = bodyOf(visible);
  const all = sectionsOf(visible);
  const top = Math.min(...all.map(({ level }) => level));
  const sections = all.filter(({ level }) => level === top);
  const left = [
    ...environmentsOf(visible, NOT_PROSE).map(({ start, end }) => ({ from: start, to: end })),
    ...argumentsOf(visible, NOT_SENTENCES),
    ...sections.filter(({ title }) => !isProseHeading(title)),
  ];
  const prose = proseOf(blankOut(visible, left));
  const found = gather();
  found.add("whole", prose.slice(body.from, body.to));
  for (const { title, from, to } of sections) {
    const kind = voiceSectionOf(title);
    if (kind !== undefined) found.add(kind, prose.slice(from, to));
  }
  return found.parts();
}

/** A Markdown or plain text file: a heading opens a section, and one under it belongs to it. */
export function proseOfMarkdown(text: string): ProseParts {
  const found = gather();
  let kind: VoiceSection | undefined;
  let level = 0;
  let prose = true;
  let fenced = false;
  let paragraph: string[] = [];
  const close = () => {
    const words = paragraph.join(" ");
    paragraph = [];
    if (!prose) return;
    found.add("whole", words);
    if (kind !== undefined) found.add(kind, words);
  };
  for (const line of text.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      close();
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading !== null) {
      close();
      const depth = (heading[1] as string).length;
      // A heading under a section belongs to it; one of its level or above opens another.
      if (level === 0 || depth <= level) {
        level = depth;
        kind = voiceSectionOf(heading[2] as string);
        prose = isProseHeading(heading[2] as string);
      }
      continue;
    }
    // Tables, pictures and rules are not sentences.
    if (line.trim() === "" || /^\s*(?:\||!\[|---+\s*$|===+\s*$)/.test(line)) {
      close();
      continue;
    }
    paragraph.push(
      line
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/`[^`]*`/g, " ")
        .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1"),
    );
  }
  close();
  return found.parts();
}

type Part = IndexedSourceText["parts"][number];

/** The text of a part without the heading the stored text begins it with. */
const underHeading = ({ section, text }: Part): string =>
  section !== "" && text.startsWith(`${section}\n`) ? text.slice(section.length) : text;

/**
 * A source as its library's index holds it: only its paragraphs, under headings that are prose. The kind of a section is
 * told by its heading; a numbered heading under one (`2.1`) keeps its kind, and any other heading counts for the whole
 * text only.
 */
export function proseOfSource(parts: readonly Part[]): ProseParts {
  const found = gather();
  let heading = "";
  let kind: VoiceSection | undefined;
  /** A paragraph the index cut in pieces is one paragraph: its pieces follow each other with no empty line between. */
  let piece: string[] = [];
  let pieceKind: VoiceSection | undefined;
  let finish: number | undefined;
  const close = () => {
    const words = piece.join(" ");
    piece = [];
    finish = undefined;
    found.add("whole", words);
    if (pieceKind !== undefined) found.add(pieceKind, words);
  };
  for (const part of parts) {
    if (part.section !== heading) {
      close();
      heading = part.section;
      const named = voiceSectionOf(heading);
      if (named !== undefined || !/^\s*\d+\.\d/.test(heading)) kind = named;
    }
    if (part.kind !== "paragraph" || !isProseHeading(heading)) {
      close();
      continue;
    }
    if (finish !== undefined && part.start - finish >= 2) close();
    piece.push(underHeading(part).trim());
    pieceKind = kind;
    finish = part.finish;
  }
  close();
  return found.parts();
}

/** A source whole, as one text to compare words with, and where each place of it is in the stored text. */
export function wholeOfSource(parts: readonly Part[]): {
  readonly text: string;
  storedPlace(at: number): number;
} {
  const kept = parts.filter(({ kind }) => kind !== "table" && kind !== "formula");
  const starts: number[] = [];
  let text = "";
  for (const part of kept) {
    if (text !== "") text += "\n\n";
    starts.push(text.length);
    text += part.text;
  }
  return {
    text,
    storedPlace(at) {
      const index = Math.max(
        0,
        starts.findLastIndex((start) => start <= at),
      );
      const part = kept[index];
      if (part === undefined) return 0;
      return Math.min(part.finish, part.start + at - (starts[index] as number));
    },
  };
}

/**
 * The voice of a project as the writer is given it (ADR-0080 decisions 4, 5 and 7): the page the person reads and edits,
 * for the whole text and for each kind of section, and the text of one manuscript that takes its place there. Only what
 * the person saved is read: nothing here is counted or guessed, and a file that is not a voice is no voice.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";

/** The kinds of section a voice has a part for (decision 5). */
export const VOICE_SECTIONS = ["introduction", "methods", "results", "discussion"] as const;
export type VoiceSection = (typeof VOICE_SECTIONS)[number];

export interface VoiceText {
  /** For the whole text. */
  readonly text: string;
  readonly sections: Readonly<Partial<Record<VoiceSection, string>>>;
}

/** One file in the application's folder of the project: the record of `voice.ts` of the server. */
export const voicePath = (workspace: string): string =>
  layoutPath(workspace, "applicationFolder", "voice.json");

/** The names a heading goes by, in English and Spanish. The first kind that has one of them is the heading's. */
const HEADINGS: readonly (readonly [VoiceSection, RegExp])[] = [
  ["introduction", /\b(?:introduction|background|introducci[oó]n|antecedentes)\b/],
  [
    "methods",
    /\b(?:methods?|methodology|materials|experimental|procedures?|m[eé]todos?|metodolog[ií]a|materiales|procedimientos?)\b/,
  ],
  ["results", /\b(?:results?|findings|resultados?|hallazgos)\b/],
  [
    "discussion",
    /\b(?:discussion|conclusions?|concluding remarks|discusi[oó]n|conclusi[oó]n|conclusiones)\b/,
  ],
];
/** Headings under which nothing is the prose of the work. */
const NOT_PROSE =
  /\b(?:references?|bibliography|acknowledge?ments?|funding|appendi(?:x|ces)|supplementary|supporting information|author contributions?|conflicts? of interest|competing interests?|declarations?|data availability|nomenclature|referencias|bibliograf[ií]a|agradecimientos|financiaci[oó]n|ap[eé]ndices?|anexos?|conflictos? de inter[eé]s(?:es)?|nomenclatura)\b/;

const plain = (heading: string) => heading.toLowerCase().replace(/\s+/g, " ").trim();

/** The kind of section a heading names; none for a heading of its own subject, which counts for the whole text only. */
export function voiceSectionOf(heading: string): VoiceSection | undefined {
  const name = plain(heading);
  if (NOT_PROSE.test(name)) return undefined;
  return HEADINGS.find(([, names]) => names.test(name))?.[0];
}

/** Whether what is under a heading is prose of the work: references, thanks and appendices are not. */
export const isProseHeading = (heading: string): boolean => !NOT_PROSE.test(plain(heading));

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
const voiceOf = (value: unknown): VoiceText => {
  const held = (value ?? {}) as { text?: unknown; sections?: Record<string, unknown> };
  const sections: Partial<Record<VoiceSection, string>> = {};
  for (const section of VOICE_SECTIONS) {
    const text = textOf(held.sections?.[section]).trim();
    if (text !== "") sections[section] = text;
  }
  return { text: textOf(held.text).trim(), sections };
};
const isEmpty = ({ text, sections }: VoiceText) =>
  text === "" && Object.keys(sections).length === 0;

/**
 * The voice the person saved, for a manuscript (project path) when one is named: its own text takes the place of the
 * project's. Undefined when nobody saved one, or the file cannot be read.
 */
export function readVoiceText(
  workspace: string,
  manuscript?: string,
): (VoiceText & { readonly version: number }) | undefined {
  let record: { kind?: unknown; version?: unknown; manuscripts?: Record<string, unknown> };
  try {
    record = JSON.parse(readFileSync(voicePath(workspace), "utf8"));
  } catch {
    return undefined;
  }
  if (record === null || typeof record !== "object" || record.kind !== "voice") return undefined;
  const version = typeof record.version === "number" ? record.version : 0;
  const own =
    manuscript !== undefined && Object.hasOwn(record.manuscripts ?? {}, manuscript)
      ? voiceOf(record.manuscripts?.[manuscript])
      : undefined;
  const voice = own !== undefined && !isEmpty(own) ? own : voiceOf(record);
  return isEmpty(voice) ? undefined : { ...voice, version };
}

/** What stands before a voice wherever a model is given one: what it is for, and what it never does. */
export const VOICE_RULE =
  "The voice of this project, written by the person. It is manner only: how sentences and paragraphs are built. It is never content: take no claim, citation, number or sentence from it or because of it, and never state a result more strongly or more weakly because of it. Use the part of the section being written; where there is none, the part for the whole text.";

/** The voice as a model reads it, under its rule. */
export function renderVoice({ text, sections }: VoiceText): string {
  const lines = [VOICE_RULE];
  if (text !== "") lines.push(`Whole text:\n${text}`);
  for (const section of VOICE_SECTIONS) {
    const part = sections[section];
    if (part !== undefined && part !== "")
      lines.push(`${section[0]?.toUpperCase()}${section.slice(1)}:\n${part}`);
  }
  return lines.join("\n\n");
}

/** A brief with the project's voice after it, when the project has one. */
export function withVoice(brief: string, workspace: string): string {
  const voice = readVoiceText(workspace);
  return voice === undefined ? brief : `${brief}\n\n${renderVoice(voice)}`;
}

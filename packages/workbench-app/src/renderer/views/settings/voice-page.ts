import type { Methods } from "@kinquiria/workbench-server/protocol";

/** What the section of the voice of a project does with its texts (ADR-0080), apart from how it is drawn. */

export type VoiceView = Methods["voice.get"]["result"];
type Draft = Methods["voice.draft"]["result"];
type Line = Draft["text"][number];
export const SECTIONS = ["introduction", "methods", "results", "discussion"] as const;
export type Section = (typeof SECTIONS)[number];
/** One text of the voice: for the whole text, or for a kind of section. */
export type Part = "whole" | Section;

export const partOf = (view: Pick<VoiceView, "text" | "sections">, part: Part): string =>
  part === "whole" ? view.text : (view.sections[part] ?? "");

/** The whole voice with one text of it changed: what is saved is always all of it. */
export const withPart = (
  { text, sections }: Pick<VoiceView, "text" | "sections">,
  part: Part,
  now: string,
): Pick<VoiceView, "text" | "sections"> =>
  part === "whole" ? { text: now, sections } : { text, sections: { ...sections, [part]: now } };

/** The text of one manuscript, when it has its own; the one of the project when none is asked about. */
export const heldFor = (
  view: VoiceView,
  manuscript: string | undefined,
): Pick<VoiceView, "text" | "sections"> | undefined =>
  manuscript === undefined ? view : view.manuscript;

/** The journals the articles are of, those with most articles first; one written with other capitals is the same. */
export function journalsOf(
  sources: readonly { readonly venue?: string }[],
): readonly { readonly key: string; readonly name: string; readonly articles: number }[] {
  const all = new Map<string, { name: string; articles: number }>();
  for (const { venue } of sources) {
    const key = journalKey(venue);
    if (key === "") continue;
    const one = all.get(key);
    all.set(key, { name: one?.name ?? venue?.trim() ?? "", articles: (one?.articles ?? 0) + 1 });
  }
  return [...all]
    .map(([key, one]) => ({ key, ...one }))
    .sort((a, b) => b.articles - a.articles || a.name.localeCompare(b.name));
}
export const journalKey = (venue: string | undefined): string =>
  (venue ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export const isWritten = (view: Pick<VoiceView, "text" | "sections">): boolean =>
  view.text !== "" || SECTIONS.some((part) => partOf(view, part) !== "");

/**
 * The draft as texts, each sentence on its line. `say` writes one in the person's language; a sentence it does not know
 * stays in English.
 */
export function textsOf(
  draft: Draft,
  say: (line: Line) => string | undefined,
): Pick<VoiceView, "text" | "sections"> {
  const english = ({ text, values }: Line) =>
    text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
  const lines = (part: readonly Line[]) =>
    part.map((line) => say(line) ?? english(line)).join("\n");
  return {
    text: lines(draft.text),
    sections: Object.fromEntries(
      SECTIONS.flatMap((part) => {
        const said = draft.sections[part];
        return said === undefined ? [] : [[part, lines(said)]];
      }),
    ),
  };
}

/**
 * Saves one text of the voice over the one the person had read. `read` and `save` are the requests, and `save` answers
 * nothing when the voice got another version meanwhile: then it is read again, because the change may be in another of its
 * texts. When it is in this one nothing is saved, and `now` is what it says.
 */
export async function savePart(
  {
    part,
    text,
    was,
    manuscript,
  }: { part: Part; text: string; was: string; manuscript?: string | undefined },
  requests: {
    read(): Promise<VoiceView>;
    save(content: ReturnType<typeof withPart>, base: number): Promise<VoiceView | undefined>;
  },
): Promise<{ saved: boolean; now: string; view: VoiceView }> {
  for (;;) {
    const view = await requests.read();
    const held = heldFor(view, manuscript) ?? { text: "", sections: {} };
    const now = partOf(held, part);
    if (now === text.trim()) return { saved: true, now, view };
    if (now !== was) return { saved: false, now, view };
    const after = await requests.save(withPart(held, part, text), view.version);
    if (after !== undefined) return { saved: true, now: text.trim(), view: after };
  }
}

/**
 * What is to read and what was read, and what the person takes from each work in a sentence of their own (ADR-0096). It is the
 * person's: nothing marks a work as read because its PDF was opened, and the agent only reads it. One file of the project, so a
 * library that cannot be written to has its marks too.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { isRecord } from "./common-schemas.js";
import { InvalidParams, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { READING_STATES } from "./reading-methods.js";

export type ReadingMark = Methods["reading.list"]["result"]["marks"][number];
export type ReadingState = NonNullable<ReadingMark["state"]>;
/** One sentence, or two; what is longer is a note. */
const MOST_WORDS = 400;

const isMark = (value: unknown): value is ReadingMark =>
  isRecord(value) &&
  typeof value.qualifiedRef === "string" &&
  typeof value.at === "string" &&
  (value.state === undefined || READING_STATES.includes(value.state as ReadingState)) &&
  (value.takeaway === undefined || typeof value.takeaway === "string");

export type Reading = ReturnType<typeof createReading>;
export function createReading(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  /** The reference as its library names it today: one joined with another is that one. */
  readonly current: (qualifiedRef: string) => string;
  readonly changed: () => void;
}) {
  const file = () => layoutPath(options.projectDir, "reading");

  function load(): readonly ReadingMark[] {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    // Damaged, it is not read as "nothing is marked": what is written over cannot be brought back.
    if (!isRecord(value) || !Array.isArray(value.marks) || !value.marks.every(isMark))
      throw refusal("rejected", "The file of what is to read cannot be read.");
    return value.marks;
  }

  /** One mark for each reference as it is named today, the newest first. Of two that were joined the newest counts. */
  function marks(): ReadingMark[] {
    const found = new Map<string, ReadingMark>();
    for (const mark of [...load()].sort((a, b) => b.at.localeCompare(a.at))) {
      const qualifiedRef = options.current(mark.qualifiedRef);
      const newer = found.get(qualifiedRef);
      found.set(qualifiedRef, { ...mark, ...newer, qualifiedRef });
    }
    return [...found.values()];
  }

  return {
    marks,
    set({ qualifiedRef, state, takeaway }: Methods["reading.set"]["params"]): void {
      const words = takeaway?.replace(/\s+/g, " ").trim();
      if (words !== undefined && words.length > MOST_WORDS)
        throw new InvalidParams(`params.takeaway: at most ${MOST_WORDS} characters`);
      const ref = options.current(qualifiedRef);
      const all = marks();
      const { state: was, takeaway: said } = all.find((one) => one.qualifiedRef === ref) ?? {};
      const next = {
        state: state === undefined ? was : state === "none" ? undefined : state,
        takeaway: words === undefined ? said : words || undefined,
      };
      if (next.state === was && next.takeaway === said) return;
      const others = all.filter((one) => one.qualifiedRef !== ref);
      const mark: ReadingMark = {
        qualifiedRef: ref,
        at: options.now().toISOString(),
        ...(next.state === undefined ? {} : { state: next.state }),
        ...(next.takeaway === undefined ? {} : { takeaway: next.takeaway }),
      };
      const kept = next.state === undefined && next.takeaway === undefined ? [] : [mark];
      writeWhole(file(), jsonText({ format: 1, marks: [...kept, ...others] }));
      options.changed();
    },
  };
}

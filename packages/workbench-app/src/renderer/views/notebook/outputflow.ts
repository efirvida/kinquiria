import type { NbOutput } from "./types";

/**
 * How a running cell's outputs combine as they arrive (ADR-0064 decision 4), as Jupyter does:
 * the first output of a run replaces what the cell held; a `display_data` carrying a `display_id`
 * that an earlier output already has (and `update: true`) replaces that output in place; two
 * stream chunks of the same stream join into one, so a progress bar rewrites one line.
 */

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : Array.isArray(value) ? value.join("") : "";

/** The display id an output was made with, kept in its metadata (nbformat has no other place for it). */
export const displayIdOf = (output: NbOutput): string | undefined => {
  if (output.output_type === "stream" || output.output_type === "error") return undefined;
  const id = (output.metadata as Record<string, unknown> | undefined)?.display_id;
  return typeof id === "string" ? id : undefined;
};

/** An output from the server with its transient `display_id` and `update` moved where nbformat allows them. */
export function stored(output: NbOutput): { output: NbOutput; update: boolean } {
  const {
    display_id: id,
    update,
    ...rest
  } = output as NbOutput & {
    display_id?: unknown;
    update?: unknown;
  };
  const clean = rest as NbOutput;
  if (typeof id !== "string" || clean.output_type === "stream" || clean.output_type === "error")
    return { output: clean, update: false };
  const metadata = { ...(clean.metadata as Record<string, unknown> | undefined), display_id: id };
  return { output: { ...clean, metadata } as NbOutput, update: update === true };
}

export function placeOutput(
  held: readonly NbOutput[],
  arrived: NbOutput,
  first: boolean,
): NbOutput[] {
  const { output, update } = stored(arrived);
  const base = first ? [] : [...held];
  const id = displayIdOf(output);
  if (id !== undefined) {
    const at = base.findIndex((candidate) => displayIdOf(candidate) === id);
    // An update replaces the output it names; so does a repeated display with the same id.
    if (at >= 0 && (update || base[at]?.output_type === output.output_type)) {
      base[at] = output;
      return base;
    }
    if (update) return base;
  }
  const last = base[base.length - 1];
  if (
    output.output_type === "stream" &&
    last?.output_type === "stream" &&
    last.name === output.name
  ) {
    base[base.length - 1] = { ...last, text: textOf(last.text) + textOf(output.text) };
    return base;
  }
  base.push(output);
  return base;
}

/**
 * What a terminal shows of a stream's text: a carriage return returns to the line's start and what
 * follows overwrites it, a backspace removes the character before it. A progress bar is one line.
 */
export function settleText(text: string): string {
  if (!text.includes("\r") && !text.includes("\b")) return text;
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    let line: string[] = [];
    let at = 0;
    for (const char of raw) {
      if (char === "\r") at = 0;
      else if (char === "\b") at = Math.max(0, at - 1);
      else {
        line[at] = char;
        at++;
      }
    }
    line = line.map((c) => c ?? " ");
    lines.push(line.join(""));
  }
  return lines.join("\n");
}

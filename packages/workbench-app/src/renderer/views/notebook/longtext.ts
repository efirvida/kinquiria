/** What the kernel says when an output passed its limit (kernel_worker.py): the bytes it left out and the limit. */
const CUT = /\n?\[kernel: (\d+) bytes of [^\n]*dropped; the cap is (\d+) bytes[^\n]*\]\s*$/;

/** The lines a long output shows before it scrolls (`.out-long` is as high as this many). */
export const LONG_LINES = 15;

export interface LongText {
  readonly text: string;
  /** Its lines are more than fit: it is drawn in a box that scrolls. */
  readonly long: boolean;
  /** The lines beyond the ones the box shows. */
  readonly more: number;
  readonly cut: { readonly bytes: number; readonly limit: number } | undefined;
}

/** A text output as it is drawn: the kernel's own line about its limit is taken out, to be said in the interface's words. Pure. */
export function longText(text: string): LongText {
  const found = CUT.exec(text);
  const body = found === null ? text : text.slice(0, found.index);
  const lines = body.replace(/\n$/, "").split("\n").length;
  return {
    text: body,
    long: lines > LONG_LINES,
    more: Math.max(0, lines - LONG_LINES),
    cut: found === null ? undefined : { bytes: Number(found[1]), limit: Number(found[2]) },
  };
}

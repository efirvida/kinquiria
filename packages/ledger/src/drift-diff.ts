/**
 * Line diff between the admitted revision of a drifted entity and its live
 * bytes (`research check`). Read-only: it reads `ledger/revisions/` and the
 * live file and writes nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "./engine.js";

export interface DiffOptions {
  /** Unchanged lines kept around each change. Default 2. */
  readonly context?: number;
  /** Lines printed before the rest is summarized as "… N more lines". Default 40. */
  readonly maxLines?: number;
}

/** Above this many LCS cells the changed stretch is shown as one replacement. */
const MAX_LCS_CELLS = 4_000_000;

type Op = { readonly t: " " | "-" | "+"; readonly s: string };

function lines(text: string): string[] {
  const parts = text.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** Longest-common-subsequence edit script, after trimming the common head and tail. */
function edits(a: readonly string[], b: readonly string[]): Op[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const ma = a.slice(head, a.length - tail);
  const mb = b.slice(head, b.length - tail);
  const ops: Op[] = a.slice(0, head).map((s) => ({ t: " ", s }));
  if ((ma.length + 1) * (mb.length + 1) > MAX_LCS_CELLS) {
    ops.push(...ma.map((s): Op => ({ t: "-", s })), ...mb.map((s): Op => ({ t: "+", s })));
  } else {
    // lcs[i][j]: length of the LCS of ma[i..] and mb[j..].
    const lcs = Array.from({ length: ma.length + 1 }, () =>
      new Array<number>(mb.length + 1).fill(0),
    );
    for (let i = ma.length - 1; i >= 0; i--)
      for (let j = mb.length - 1; j >= 0; j--)
        (lcs[i] as number[])[j] =
          ma[i] === mb[j]
            ? ((lcs[i + 1] as number[])[j + 1] as number) + 1
            : Math.max(
                (lcs[i + 1] as number[])[j] as number,
                (lcs[i] as number[])[j + 1] as number,
              );
    let i = 0;
    let j = 0;
    while (i < ma.length && j < mb.length) {
      if (ma[i] === mb[j]) {
        ops.push({ t: " ", s: ma[i] as string });
        i++;
        j++;
      } else if (
        ((lcs[i + 1] as number[])[j] as number) >= ((lcs[i] as number[])[j + 1] as number)
      ) {
        ops.push({ t: "-", s: ma[i++] as string });
      } else {
        ops.push({ t: "+", s: mb[j++] as string });
      }
    }
    while (i < ma.length) ops.push({ t: "-", s: ma[i++] as string });
    while (j < mb.length) ops.push({ t: "+", s: mb[j++] as string });
  }
  ops.push(...a.slice(a.length - tail).map((s): Op => ({ t: " ", s })));
  return ops;
}

/**
 * `- ` removed, `+ ` added and `  ` unchanged lines, with `context` unchanged
 * lines around each change and `  …` where more were skipped between changes.
 * Output past `maxLines` is replaced by one "… N more lines" line.
 */
export function lineDiff(admitted: string, live: string, options: DiffOptions = {}): string[] {
  const context = options.context ?? 2;
  const maxLines = options.maxLines ?? 40;
  const ops = edits(lines(admitted), lines(live));
  if (!ops.some((o) => o.t !== " ")) {
    return admitted === live ? [] : ["(only the line endings or the final newline differ)"];
  }
  const keep = ops.map((o) => o.t !== " ");
  const near = ops.map((_, i) => {
    for (let d = -context; d <= context; d++) if (keep[i + d]) return true;
    return false;
  });
  const out: string[] = [];
  let skipped = false;
  ops.forEach((o, i) => {
    if (!near[i]) {
      skipped = out.length > 0;
      return;
    }
    if (skipped) out.push("  …");
    skipped = false;
    out.push(`${o.t} ${o.s}`);
  });
  return out.length > maxLines
    ? [...out.slice(0, maxLines), `… ${out.length - maxLines} more lines`]
    : out;
}

/**
 * The lines to print under a `content-hash-mismatch` finding: the diff, or the
 * reason there is none. `admittedByteHash` is `sha256:<hex>` of the admitted bytes.
 */
export function describeDrift(
  root: string,
  drift: { readonly path: string; readonly admittedByteHash?: string },
  options: DiffOptions = {},
): string[] {
  const hex = drift.admittedByteHash?.replace(/^sha256:/, "");
  const retained = hex ? join(root, "ledger/revisions", hex.slice(0, 2), `${hex}.json`) : undefined;
  let admitted: string | undefined;
  if (retained && existsSync(retained)) {
    const bytes = readFileSync(retained, "utf8");
    if (sha256Hex(bytes) === drift.admittedByteHash) admitted = bytes;
  }
  if (admitted === undefined)
    return [
      `admitted revision bytes not available${retained ? ` (no intact ${retained.slice(root.length + 1)})` : " (the finding names no admitted revision)"}; compare by hash only`,
    ];
  let live: string;
  try {
    live = readFileSync(join(root, drift.path), "utf8");
  } catch {
    return [`live file not readable: ${drift.path}`];
  }
  return lineDiff(admitted, live, options);
}

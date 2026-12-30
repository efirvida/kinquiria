/**
 * Whether what came out of a run is what was kept. A picture is its pixels, not its bytes: the date and the program in a file
 * say nothing of what it shows. A number is its value: two that differ only by how a computer adds are the same.
 */
import { inflateSync } from "node:zlib";
import { type ComparedTable, compareTables, parseCsv } from "@kinquiria/formats";
import type { Kept } from "./notebook-notes.js";

/** Two numbers closer than this, each to the size of the other, are the same one. */
const SAME = 1e-9;

export type Comparison =
  | { readonly same: true }
  | {
      readonly same: false;
      /** Of two tables that can be laid one over the other: the values of both, how many differ, and by how much at most. */
      readonly values?: number;
      readonly changed?: number;
      /** 0.02 is two per cent; nothing when a change is not between two numbers. */
      readonly most?: number;
    };

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** What draws a PNG: its size and colours, and its pixels unpacked. */
function drawn(bytes: Buffer): Buffer | undefined {
  if (!bytes.subarray(0, 8).equals(PNG)) return undefined;
  const shape: Buffer[] = [];
  const pixels: Buffer[] = [];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const kind = bytes.toString("latin1", at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (kind === "IDAT") pixels.push(data);
    else if (["IHDR", "PLTE", "tRNS"].includes(kind)) shape.push(data);
    at += length + 12;
  }
  try {
    return Buffer.concat([...shape, inflateSync(Buffer.concat(pixels))]);
  } catch {
    return undefined;
  }
}

/** An SVG without its record of who made it and when, and with its names in the order they come: a program makes them up each time. */
function plainSvg(bytes: Buffer): string {
  const text = bytes
    .toString("utf8")
    .replace(/<metadata>[\s\S]*?<\/metadata>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const names = new Map<string, string>();
  for (const [, name] of text.matchAll(/\bid="([^"]+)"/g))
    if (name !== undefined && !names.has(name)) names.set(name, `n${names.size}`);
  return text
    .replace(/\bid="([^"]+)"/g, (_, name: string) => `id="${names.get(name)}"`)
    .replace(/#([\w:.-]+)/g, (whole, name: string) =>
      names.has(name) ? `#${names.get(name)}` : whole,
    );
}

/** How far two values are, each to the size of the other; nothing when one is not a number. */
function apart(one: string, other: string): number | undefined {
  const [a, b] = [Number(one), Number(other)];
  if (one.trim() === "" || other.trim() === "" || !Number.isFinite(a) || !Number.isFinite(b))
    return undefined;
  return a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
}

function compareRecords(compared: ComparedTable | undefined): Comparison {
  if (compared === undefined) return { same: false };
  let changed = 0;
  let most = 0;
  let words = false;
  for (const { cells, only } of compared.rows) {
    if (only !== undefined) return { same: false };
    for (const { text, was } of cells) {
      if (was === undefined) continue;
      const by = apart(was, text);
      if (by !== undefined && by <= SAME) continue;
      changed += 1;
      if (by === undefined) words = true;
      else most = Math.max(most, by);
    }
  }
  return changed === 0
    ? { same: true }
    : { same: false, values: compared.values, changed, ...(words ? {} : { most }) };
}

const NUMBERS = /[-−+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
/** What was printed: the same words with the same numbers. An address in the memory of the computer is another each time. */
function compareWords(was: string, now: string): Comparison {
  const plain = (text: string) => text.replace(/\b0x[0-9a-fA-F]+\b/g, "0x").trim();
  const [before, after] = [plain(was), plain(now)];
  if (before.replace(NUMBERS, "#") !== after.replace(NUMBERS, "#")) return { same: false };
  const other = after.match(NUMBERS) ?? [];
  const moved = (before.match(NUMBERS) ?? []).map((one, i) =>
    apart(one.replace("−", "-"), (other[i] as string).replace("−", "-")),
  );
  const changed = moved.filter((by) => by === undefined || by > SAME);
  return changed.length === 0
    ? { same: true }
    : {
        same: false,
        values: moved.length,
        changed: changed.length,
        most: Math.max(...changed.map((by) => by ?? 0)),
      };
}

export function compareKept(was: Kept["mime"], kept: Buffer, now: Kept): Comparison {
  if (was !== now.mime) return { same: false };
  if (kept.equals(now.bytes)) return { same: true };
  if (was === "image/png") {
    const [one, other] = [drawn(kept), drawn(now.bytes)];
    return { same: one !== undefined && other !== undefined && one.equals(other) };
  }
  if (was === "image/svg+xml") return { same: plainSvg(kept) === plainSvg(now.bytes) };
  if (was === "text/csv")
    return compareRecords(
      compareTables(parseCsv(kept.toString("utf8")), parseCsv(now.bytes.toString("utf8"))),
    );
  return compareWords(kept.toString("utf8"), now.bytes.toString("utf8"));
}

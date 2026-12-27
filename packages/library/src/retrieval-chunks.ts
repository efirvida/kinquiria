/**
 * Chunks of extracted text — ADR-0018 decision 8, the unit both the lexical and the vector signal index.
 *
 * One chunk per block (paragraph, abstract, table, figure caption, formula) — except that consecutive small
 * paragraphs of one section are merged up to about 600 characters, because an extractor that cuts the text into
 * tiny blocks (pdf.js: median 73 characters) would otherwise scatter the evidence of a passage over many chunks;
 * a heading is merged into the paragraph that follows it; a title block is not a chunk; a block under 40 characters is dropped unless it is
 * a table or a formula; a block over about 1,200 characters is cut after sentence ends, and a table after a row: its
 * later parts carry its first lines (`tableHead`), or their numbers would be of nothing. The title and the
 * section are stored beside the chunk, never added to the indexed text (measured: no gain).
 *
 * The list of references is kept as chunks of the kind `reference`: it is read with the text, and a search leaves it out,
 * because its titles have the words of every question of the field and answer none.
 *
 * A change of any rule here is a new `CHUNKER_VERSION`: every persisted index then rebuilds itself.
 */

import { createHash } from "node:crypto";
import type { IndexInput } from "./retrieve.js";
import type { BlockRegion, ExtractedText } from "./text.js";

export const CHUNKER_VERSION = "chunks@4";

export interface ChunkOptions {
  /** Longest chunk in characters before a block is split. Default 1,200. */
  readonly maxChars?: number;
  /** Blocks shorter than this are skipped, except tables, formulas and whole sentences. Default 40. */
  readonly minChars?: number;
  /** Soft size up to which small paragraphs of a section are merged. Default 600. */
  readonly targetChars?: number;
}

/** A paragraph shorter than this is small: it may be merged with its neighbours. Longer ones stand alone. */
const SMALL_BLOCK = 400;
/** A merged chunk carries at most this many regions; beyond it the first ones are kept and the rest dropped. */
const MAX_REGIONS = 12;

export interface Chunk {
  /** Stable: sha256 of source, text asset, range and chunker version. */
  readonly chunkId: string;
  readonly sourceId: string;
  /** Hash of the extracted text the range indexes. */
  readonly textAsset: string;
  readonly extractor: string;
  /** Range of the chunk in the stored text: `text.slice(start, end) === chunk text`. */
  readonly start: number;
  readonly end: number;
  readonly section: string;
  readonly kind: string;
  readonly regions?: readonly BlockRegion[];
  readonly abstractOnly: boolean;
  readonly text: string;
  /** Of a part of a table that is not its first: the lines it begins with, which name it and its columns. */
  readonly tableHead?: string;
}

/** A heading over the list of references, with or without its number. */
const REFERENCES =
  /^[\d.\sIVX]*(r\s?eferences|bibliography|bibliographical references|literature cited|works cited|referencias|bibliografía|références|literatur(verzeichnis)?|riferimenti|bibliografia|referências)\W*$/i;
const isReferences = (section: string): boolean =>
  REFERENCES.test(section.split(" > ").at(-1) ?? "");

const KEEP_SHORT = new Set(["table", "formula"]);
/** "Three patients died." is short and says something; "Fig. 3" and the number of a page do not. */
const isSentence = (text: string): boolean =>
  /[.!?]["”)]?$/.test(text.trim()) && (text.match(/\p{L}{2,}/gu) ?? []).length >= 3;

/** The caption of a table and the names of its columns, as a table is written here: its first two lines. */
const TABLE_HEAD = 400;
const headOf = (table: string): string =>
  table.split("\n", 2).join("\n").slice(0, TABLE_HEAD).trim();

/** Pieces of `text` of at most `cap` characters, cut after sentence ends (or lines, or spaces), with their offsets. */
export function splitText(
  text: string,
  cap = 1200,
  boundary = /(?<=[.!?;:])\s+(?=[\p{Lu}\p{N}¿¡"“([])|\n+/gu,
): { text: string; offset: number }[] {
  if (text.length <= cap) return [{ text, offset: 0 }];
  const units: [number, number][] = [];
  let last = 0;
  for (let m = boundary.exec(text); m !== null; m = boundary.exec(text)) {
    units.push([last, m.index]);
    last = m.index + m[0].length;
  }
  units.push([last, text.length]);
  // A unit longer than the cap is cut at the last space before it.
  const flat: [number, number][] = [];
  for (const [s, e] of units) {
    let start = s;
    while (e - start > cap) {
      let cut = text.lastIndexOf(" ", start + cap);
      if (cut <= start) cut = start + cap;
      flat.push([start, cut]);
      start = cut;
      while (start < e && /\s/.test(text[start] ?? "")) start++;
    }
    if (start < e) flat.push([start, e]);
  }
  const pieces: [number, number][] = [];
  let current: [number, number] | undefined;
  for (const [s, e] of flat) {
    if (current !== undefined && e - current[0] <= cap) current[1] = e;
    else {
      if (current !== undefined) pieces.push(current);
      current = [s, e];
    }
  }
  if (current !== undefined) pieces.push(current);
  return pieces.map(([s, e]) => ({ text: text.slice(s, e), offset: s }));
}

export function chunkId(sourceId: string, textAsset: string, start: number, end: number): string {
  return `chunk:${createHash("sha256")
    .update(`${sourceId}\n${textAsset}\n${start}\n${end}\n${CHUNKER_VERSION}`)
    .digest("hex")
    .slice(0, 32)}`;
}

interface Open {
  start: number;
  end: number;
  section: string;
  /** Every part is a small paragraph, so the chunk may take more. */
  mergeable: boolean;
  regions: BlockRegion[];
  /** The block that carries the range's kind, for a chunk that is not a merge. */
  block: Block;
  text: string;
  parts: number;
}

type Block = Extract<ExtractedText, { status: "extracted" }>["blocks"][number];

/** The chunks of one input, in text order. An input without extracted text has none. */
export function chunkExtracted(input: IndexInput, opts: ChunkOptions = {}): Chunk[] {
  const extracted = input.extracted;
  if (extracted === undefined) return [];
  const cap = opts.maxChars ?? 1200;
  const min = opts.minChars ?? 40;
  const target = Math.min(opts.targetChars ?? 600, cap);
  const out: Chunk[] = [];
  const emit = (item: Open): void => {
    // A merge is exactly the stored text of its range (blocks are separated by "\n\n", and a block skipped as too
    // short between two merged ones stays inside the range).
    const text = item.parts > 1 ? extracted.text.slice(item.start, item.end) : item.text;
    const regions = item.regions.slice(0, MAX_REGIONS);
    const table = item.block.kind === "table";
    for (const piece of table ? splitText(text, cap, /\n+/g) : splitText(text, cap)) {
      const from = item.start + piece.offset;
      const to = from + piece.text.length;
      out.push({
        chunkId: chunkId(input.sourceId, extracted.textHash, from, to),
        sourceId: input.sourceId,
        textAsset: extracted.textHash,
        extractor: extracted.extractor,
        start: from,
        end: to,
        section: item.section,
        kind: isReferences(item.section) ? "reference" : item.block.kind,
        ...(regions.length === 0 ? {} : { regions }),
        abstractOnly: input.abstractOnly === true,
        text: piece.text,
        ...(table && piece.offset > 0 ? { tableHead: headOf(text) } : {}),
      });
    }
  };
  let open: Open | undefined;
  const flush = (): void => {
    if (open !== undefined) emit(open);
    open = undefined;
  };
  let heading: Block | undefined;
  for (const block of extracted.blocks) {
    if (block.kind === "title") continue;
    if (block.kind === "heading") {
      flush();
      heading = block;
      continue;
    }
    const pending = heading;
    heading = undefined;
    if (block.text.length < min && !KEEP_SHORT.has(block.kind) && !isSentence(block.text)) continue;
    // Blocks are separated by "\n\n", so a merged span is exactly the stored text from the heading's start.
    const joined =
      pending !== undefined && block.kind === "paragraph" && block.start - pending.end <= 2;
    const item: Open = {
      start: joined ? pending.start : block.start,
      end: block.end,
      section: block.section,
      mergeable: block.kind === "paragraph" && block.text.length < SMALL_BLOCK,
      regions: [...(block.regions ?? [])],
      block,
      text: joined ? `${pending.text}\n\n${block.text}` : block.text,
      parts: 1,
    };
    if (
      open?.mergeable &&
      item.mergeable &&
      !joined &&
      open.section === item.section &&
      item.end - open.start <= target
    ) {
      open.end = item.end;
      open.parts++;
      open.regions.push(...item.regions);
      continue;
    }
    flush();
    if (item.mergeable) open = item;
    else emit(item);
  }
  flush();
  return out;
}

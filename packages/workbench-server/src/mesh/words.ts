/** The words of a file of text, one at a time, without making a text of the whole of it. */
import { MeshTrouble } from "./model.js";

const SPACE = 32;
const LINE_END = 10;

export class Words {
  readonly bytes: Uint8Array;
  readonly end: number;
  at: number;
  constructor(bytes: Uint8Array, at = 0, end = bytes.length) {
    this.bytes = bytes;
    this.at = at;
    this.end = end;
  }
  #text(from: number, to: number): string {
    let text = "";
    for (let i = from; i < to; i++) text += String.fromCharCode(this.bytes[i] ?? 0);
    return text;
  }
  /** The next word, or nothing at the end. */
  next(): string | undefined {
    const { bytes, end } = this;
    let from = this.at;
    while (from < end && (bytes[from] ?? 0) <= SPACE) from++;
    let to = from;
    while (to < end && (bytes[to] ?? 0) > SPACE) to++;
    this.at = to;
    return to === from ? undefined : this.#text(from, to);
  }
  word(): string {
    const word = this.next();
    if (word === undefined) throw new MeshTrouble("short");
    return word;
  }
  number(): number {
    const word = this.word();
    const value = Number(word);
    if (!Number.isNaN(value)) return value;
    if (/^[-+]?nan/i.test(word)) return Number.NaN;
    if (/^[-+]?inf/i.test(word)) return word.startsWith("-") ? -Infinity : Infinity;
    throw new MeshTrouble("not");
  }
  /** The rest of this line. */
  line(): string {
    const from = this.at;
    let to = from;
    while (to < this.end && this.bytes[to] !== LINE_END) to++;
    this.at = Math.min(this.end, to + 1);
    return this.#text(from, to).replace(/\r$/, "");
  }
  /** The next line that says something, or nothing at the end. */
  saying(): string | undefined {
    while (this.at < this.end) {
      const line = this.line().trim();
      if (line !== "") return line;
    }
    return undefined;
  }
}

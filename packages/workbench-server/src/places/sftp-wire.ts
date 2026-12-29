/** The words of SFTP, version 3 (draft-ietf-secsh-filexfer-02), which is the one that OpenSSH speaks. */
import type { PlaceStat } from "./place-files.js";

export const ASK = {
  init: 1,
  open: 3,
  close: 4,
  read: 5,
  write: 6,
  lstat: 7,
  setstat: 9,
  opendir: 11,
  readdir: 12,
  remove: 13,
  mkdir: 14,
  rmdir: 15,
  realpath: 16,
  stat: 17,
  rename: 18,
  extended: 200,
} as const;
export const ANSWER = {
  version: 2,
  status: 101,
  handle: 102,
  data: 103,
  name: 104,
  attrs: 105,
  extended: 201,
} as const;
export const STATUS = { ok: 0, end: 1, noFile: 2, denied: 3, unsupported: 8 } as const;
export const OPEN = { read: 1, write: 2, create: 8, exclusive: 32 } as const;

const HAS = { size: 1, owner: 2, mode: 4, times: 8, more: 0x80000000 } as const;

export const u32 = (value: number): Buffer => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0);
  return out;
};
export const u64 = (value: number): Buffer => {
  const out = Buffer.alloc(8);
  out.writeBigUInt64BE(BigInt(value));
  return out;
};
export const text = (value: string | Buffer): Buffer => {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  return Buffer.concat([u32(bytes.length), bytes]);
};
export const mode = (value: number | undefined): Buffer =>
  value === undefined ? u32(0) : Buffer.concat([u32(HAS.mode), u32(value)]);

export interface Attributes extends PlaceStat {
  readonly mode: number | undefined;
}

/** The bits that say what a file is. Not the keys of a table: Biome 2 writes octal keys as other numbers. */
function kindOf(mode = 0): PlaceStat["kind"] {
  const bits = mode & 0o170000;
  if (bits === 0o100000) return "file";
  if (bits === 0o040000) return "folder";
  return bits === 0o120000 ? "link" : "other";
}

/** Reads a packet from its beginning to its end. Past its end it throws, as with any packet that is not what it says. */
export class Reader {
  #at = 0;
  constructor(readonly bytes: Buffer) {}
  get left(): number {
    return this.bytes.length - this.#at;
  }
  byte(): number {
    this.#at += 1;
    return this.bytes.readUInt8(this.#at - 1);
  }
  u32(): number {
    this.#at += 4;
    return this.bytes.readUInt32BE(this.#at - 4);
  }
  u64(): number {
    this.#at += 8;
    return Number(this.bytes.readBigUInt64BE(this.#at - 8));
  }
  raw(): Buffer {
    const size = this.u32();
    if (size > this.left) throw new RangeError("a text longer than its packet");
    this.#at += size;
    return this.bytes.subarray(this.#at - size, this.#at);
  }
  text(): string {
    return this.raw().toString("utf8");
  }
  attributes(): Attributes {
    const has = this.u32();
    const bytes = has & HAS.size ? this.u64() : 0;
    if (has & HAS.owner) this.#at += 8;
    const mode = has & HAS.mode ? this.u32() : undefined;
    let changed = 0;
    if (has & HAS.times) {
      this.#at += 4;
      changed = this.u32() * 1000;
    }
    if (has & HAS.more)
      for (let more = this.u32(); more > 0; more -= 1) {
        this.raw();
        this.raw();
      }
    return { kind: kindOf(mode), bytes, changed, mode };
  }
}

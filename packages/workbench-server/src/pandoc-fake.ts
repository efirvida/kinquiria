/**
 * A stand-in for the Pandoc release: a real WebAssembly program, made here byte by byte, that writes `made.docx` in the folder
 * it is given and nothing else. So the download, the process and its closed folder are the true ones.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type FakeMode, serveArchive, zipTree } from "./managed-tool-fake.js";
import { PANDOC_VERSION, RELEASE_OVERRIDE_ENV } from "./pandoc-tool.js";

const FOLDER = `pandoc-${PANDOC_VERSION}-wasm`;
/** What the document holds: the signature of every `.docx`, and a word to know it by. */
export const FAKE_DOCUMENT = "PK\u0003\u0004made by a stand-in";

const [I32, I64] = [0x7f, 0x7e];
const size = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...size(n >> 7)]);
const text = (value: string) => [...size(value.length), ...Buffer.from(value, "latin1")];
const section = (id: number, ...entries: number[][]) => {
  const body = [...size(entries.length), ...entries.flat()];
  return [id, ...size(body.length), ...body];
};
/** `i32.const`, whose numbers are signed: up to 63 in one byte. */
const i32 = (n: number): number[] => (n < 64 ? [0x41, n] : [0x41, (n & 127) | 128, n >> 7]);

/** Where things are in its memory. */
const AT = { file: 0, part: 8, written: 16, name: 32, body: 64 };
export function fakePandoc(name = "made.docx", document = FAKE_DOCUMENT): Buffer {
  const start = [
    0, // No variables.
    // path_open(3, 0, name, its length, create | truncate, the right to write, 0, 0, file)
    ...[...i32(3), ...i32(0), ...i32(AT.name), ...i32(name.length), ...i32(9)],
    ...[0x42, 0xc0, 0, 0x42, 0, ...i32(0), ...i32(AT.file), 0x10, 0, 0x1a],
    // fd_write(what is in `file`, part, 1, written)
    ...[...i32(AT.file), 0x28, 2, 0, ...i32(AT.part), ...i32(1), ...i32(AT.written)],
    ...[0x10, 1, 0x1a, 0x0b],
  ];
  const le = (n: number) => [n & 255, n >> 8, 0, 0];
  const WASI = text("wasi_snapshot_preview1");
  return Buffer.from([
    ...[0, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
    ...section(
      1,
      [0x60, 9, I32, I32, I32, I32, I32, I64, I64, I32, I32, 1, I32],
      [0x60, 4, I32, I32, I32, I32, 1, I32],
      [0x60, 0, 0],
    ),
    ...section(2, [...WASI, ...text("path_open"), 0, 0], [...WASI, ...text("fd_write"), 0, 1]),
    ...section(3, [2]),
    ...section(5, [0, 1]),
    ...section(7, [...text("memory"), 2, 0], [...text("_start"), 0, 2]),
    ...section(10, [...size(start.length), ...start]),
    ...section(
      11,
      [0, ...i32(AT.part), 0x0b, 8, ...le(AT.body), ...le(document.length)],
      [0, ...i32(AT.name), 0x0b, ...text(name)],
      [0, ...i32(AT.body), 0x0b, ...text(document)],
    ),
  ]);
}

export const servePandoc = (mode: FakeMode = "good") =>
  serveArchive({
    archive: zipTree([
      { name: `${FOLDER}/pandoc.wasm`, body: fakePandoc() },
      { name: `${FOLDER}/COPYING.md`, body: Buffer.from("GPL") },
    ]),
    mode,
    envName: RELEASE_OVERRIDE_ENV,
    name: "pandoc.zip",
    archiveKind: "zip",
  });

/** Puts the stand-in where the application keeps its own. */
export function installFakePandoc(home: string): void {
  mkdirSync(join(home, FOLDER), { recursive: true });
  writeFileSync(join(home, FOLDER, "pandoc.wasm"), fakePandoc());
}

/**
 * The process that runs Pandoc (`word-manuscript.ts`). It is one of its own so that it can be stopped, and because a program
 * compiled to WebAssembly holds its thread. It is given one folder, which it sees as `/`: no other file, and no network.
 *
 * `argv`: the program, the folder, and what Pandoc is asked. Its exit is Pandoc's; what it says goes to stderr.
 */
import { readFile } from "node:fs/promises";
import { WASI } from "node:wasi";

const [program = "", folder = "", ...asked] = process.argv.slice(2);
const wasi = new WASI({
  version: "preview1",
  args: ["pandoc", ...asked],
  env: { PWD: "/" },
  preopens: { "/": folder },
  returnOnExit: true,
});
/** What Node has of WebAssembly, which its types leave to those of a browser. */
const { compile, instantiate } = (globalThis as unknown as { WebAssembly: Compiler }).WebAssembly;
interface Compiler {
  compile(bytes: Buffer): Promise<object>;
  instantiate(program: object, imports: object): Promise<object>;
}
process.exitCode = wasi.start(
  await instantiate(await compile(await readFile(program)), wasi.getImportObject()),
);

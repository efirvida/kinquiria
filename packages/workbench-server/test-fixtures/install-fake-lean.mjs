// Puts a stand-in Lean where the application keeps the real one (`<app data>/tools/lean/`), with no Mathlib: launchers that
// run `fake-lean.mjs`. For tests and the UI specs; nothing here reaches a network.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "fake-lean.mjs");
const quote = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;

/** `home` is `<app data>/tools/lean`; the answer is the folder of that version. */
export function installFakeLean(home, { folder = "lean-4.37.1-linux" } = {}) {
  const top = join(home, folder);
  mkdirSync(join(top, "bin"), { recursive: true });
  mkdirSync(join(top, "mathlib"), { recursive: true });
  for (const program of ["lean", "leanchecker"]) {
    const file = join(top, "bin", program);
    writeFileSync(file, `#!/bin/sh\nexec ${[process.execPath, SCRIPT, program].map(quote).join(" ")} "$@"\n`);
    chmodSync(file, 0o755);
  }
  return top;
}

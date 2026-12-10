// Puts a stand-in LTeX+ where the application keeps the real one (`<app data>/tools/ltex-plus/`): a launcher that runs
// `fake-ltex.mjs` (the same stdio protocol, a few fixed findings), and the module jars of five languages so that Settings has a
// list to show. For tests and the UI specs; nothing here reaches a network or needs Java.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FAKE_LTEX_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "fake-ltex.mjs");

/** `home` is `<app data>/tools/ltex-plus`; `args` are the options of `fake-ltex.mjs` (a slower start, a log, ...). */
export function installFakeLtex(home, { args = [], version = "19.0.0" } = {}) {
  const top = join(home, `ltex-ls-plus-${version}`);
  mkdirSync(join(top, "bin"), { recursive: true });
  mkdirSync(join(top, "lib"), { recursive: true });
  const quoted = [process.execPath, FAKE_LTEX_SCRIPT, ...args].map((a) => `'${String(a).replaceAll("'", "'\\''")}'`).join(" ");
  const launcher = join(top, "bin", "ltex-ls-plus");
  writeFileSync(launcher, `#!/bin/sh\nexec ${quoted} "$@"\n`);
  chmodSync(launcher, 0o755);
  for (const module of ["en", "es", "de", "fr", "pt"]) writeFileSync(join(top, "lib", `language-${module}-6.8.jar`), "");
  return launcher;
}

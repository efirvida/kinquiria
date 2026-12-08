/**
 * Which characters `pdflatex` can print in the text the preprocessor generates (M2 of v1-close, item 2).
 *
 * The rule, asked of TeX itself and not guessed: the installed `pdflatex` is run once on a tiny `article` document in which
 * each candidate character sits alone in an `\hbox`, behind a marker the log repeats. A character is printable when TeX
 * reports no error (`! LaTeX Error: Unicode character … not set up for use with LaTeX`, or an `unavailable in encoding`
 * error of a command the kernel declares for it) and no `Missing character` warning between its marker and the next one.
 * That is the default font set up of `article` (OT1 text with the kernel's TS1 symbols): accented Latin letters, the
 * dashes, quotes, `€`, `°`, `×` and `→` pass on TeX Live 2026; Greek, `≤`, `−`, `∞`, emoji, Hebrew and every combining
 * mark do not. The answer for a character is kept for the life of the process, per `pdflatex` found.
 *
 * Limit, deliberate: the probe knows nothing of the person's preamble. A manuscript that loads `fontenc`, `textgreek`,
 * `babel` with Greek, `newunicodechar`, `ucs` or a font package can print more than this; such a character is replaced
 * here though it could have printed. That is the safer error: a boxed code point in the PDF and a sentence in the build
 * result, against a build that stops for text the person did not type.
 *
 * When the probe cannot run (no `pdflatex`, time limit, no log) the conservative set stands: the letters of the Latin-1
 * Supplement (U+00C0 to U+00FF without × and ÷), which every encoding of LaTeX prints.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Route, Toolchain } from "./manuscript-build.js";

const PROBE_TIMEOUT_MS = 30_000;
const PROBE_LOG_BYTES = 8 * 1024 * 1024;
/** Characters asked in one run: a run takes about 0.1 s and each character costs a few hundred bytes of log. */
const BATCH = 1500;

/** The characters of U+0080 and above in `text`, by code point, each once. A lone surrogate is a character of its own. */
export function nonAscii(text: string): string[] {
  const found = new Set<string>();
  for (const char of text) if ((char.codePointAt(0) as number) > 0x7f) found.add(char);
  return [...found];
}

/** `U+03C3`: four hex digits at least. */
export const codePoint = (char: string): string =>
  `U+${(char.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}`;

/** What stands when the probe cannot run. */
export function conservativePrintable(char: string): boolean {
  const code = char.codePointAt(0) as number;
  return code >= 0xc0 && code <= 0xff && code !== 0xd7 && code !== 0xf7;
}

const isSurrogate = (char: string) => {
  const code = char.codePointAt(0) as number;
  return code >= 0xd800 && code <= 0xdfff;
};

/** The probe document for `chars` (all valid scalar values), one per line. */
export function probeSource(chars: readonly string[]): string {
  return [
    "\\documentclass{article}",
    "\\def\\kqmark#1{\\message{<<K:#1>>}}",
    "\\begin{document}",
    ...chars.map(
      (char) =>
        `\\kqmark{${(char.codePointAt(0) as number).toString(16).toUpperCase()}}\\setbox0\\hbox{${char}}`,
    ),
    "\\message{<<K:END>>}",
    "\\end{document}",
    "",
  ].join("\n");
}

/** The characters of the probe's log that TeX could not print, by code point. */
export function unprintableIn(log: string): Set<number> | undefined {
  const parts = log.split(/<<K:([0-9A-F]+|END)>>/);
  if (parts.length < 3 || !parts.includes("END")) return undefined;
  const bad = new Set<number>();
  for (let at = 1; at < parts.length; at += 2) {
    if (parts[at] === "END") continue;
    const body = parts[at + 1] as string;
    if (/(^|\n)! /.test(body) || /Missing character/.test(body))
      bad.add(Number.parseInt(parts[at] as string, 16));
  }
  return bad;
}

export interface PrintableProbe {
  /** The characters among `chars` that `pdflatex` cannot print. */
  unprintable(chars: readonly string[]): Promise<Set<string>>;
}

/** The answers are kept per `pdflatex` for the life of the process. */
const known = new Map<string, Map<string, boolean>>();

export function pdflatexProbe(deps: {
  readonly toolchain: Toolchain;
  readonly env: Readonly<Record<string, string | undefined>>;
}): PrintableProbe {
  return {
    async unprintable(chars) {
      const command = deps.toolchain.find("pdflatex");
      const answers = known.get(command ?? "") ?? new Map<string, boolean>();
      known.set(command ?? "", answers);
      const open = chars.filter((char) => !answers.has(char));
      for (const char of open) if (isSurrogate(char)) answers.set(char, false);
      const toAsk = open.filter((char) => !answers.has(char));
      for (let from = 0; from < toAsk.length; from += BATCH) {
        const batch = toAsk.slice(from, from + BATCH);
        const verdict = command === undefined ? undefined : await ask(deps, command, batch);
        for (const char of batch) {
          // With no verdict nothing is remembered: the next build may find the probe working.
          if (verdict !== undefined) answers.set(char, !verdict.has(char.codePointAt(0) as number));
        }
      }
      return new Set(
        chars.filter((char) =>
          answers.has(char) ? answers.get(char) === false : !conservativePrintable(char),
        ),
      );
    },
  };
}

async function ask(
  deps: {
    readonly toolchain: Toolchain;
    readonly env: Readonly<Record<string, string | undefined>>;
  },
  command: string,
  chars: readonly string[],
): Promise<Set<number> | undefined> {
  let folder: string | undefined;
  try {
    folder = await mkdtemp(join(tmpdir(), "kq-probe-"));
    await writeFile(join(folder, "probe.tex"), probeSource(chars), "utf8");
    const run = await deps.toolchain.run({
      command,
      args: [
        "-interaction=nonstopmode",
        "-no-shell-escape",
        "-output-directory",
        folder,
        "probe.tex",
      ],
      cwd: folder,
      // A long line keeps each marker and each error on a line of its own in the log.
      env: { ...deps.env, max_print_line: "100000", error_line: "254", half_error_line: "238" },
      timeoutMs: PROBE_TIMEOUT_MS,
      maxLogBytes: PROBE_LOG_BYTES,
    });
    if (run.startError !== undefined || run.timedOut || run.cancelled || run.logTruncated)
      return undefined;
    return unprintableIn(run.log);
  } catch {
    return undefined;
  } finally {
    if (folder !== undefined)
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * The `unprintable` option of the preprocessor for a route: the probe, when the build is run by `pdflatex` (itself, or
 * `latexmk` told to use it); nothing for `xelatex`, `lualatex` and Tectonic, which take Unicode text.
 */
export function unprintableOf(
  route: Route,
  toolchain: Toolchain,
  env: Readonly<Record<string, string | undefined>>,
): { unprintable?: (chars: readonly string[]) => Promise<ReadonlySet<string>> } {
  if (route.tool !== "pdflatex" && !(route.tool === "latexmk" && route.engine === "pdflatex"))
    return {};
  const probe = pdflatexProbe({ toolchain, env });
  return { unprintable: (chars) => probe.unprintable(chars) };
}

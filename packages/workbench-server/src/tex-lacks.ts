/**
 * All that a LaTeX lacks for a document. LaTeX stops at the first package it does not find, so a person who brings a
 * finished work to a small LaTeX would install and build again a dozen times. Here the packages that the document names are
 * looked for at once, and what the packages found ask for in their turn.
 */
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Toolchain } from "./manuscript-build.js";

const NAMED =
  /\\(usepackage|RequirePackage(?:WithOptions)?|documentclass|LoadClass(?:WithOptions)?)\s*(?:\[[^\]]*\])?\s*\{([^{}#\\]*)\}/g;
/** Packages ask for packages: this deep, and no more. */
const ROUNDS = 12;
const MAX_LACKED = 40;
const LOOK_MS = 10_000;

/** The packages and classes a source names, as files. */
export function packagesOf(source: string): string[] {
  const text = source.replace(/(?<!\\)%.*$/gm, "");
  return [...text.matchAll(NAMED)].flatMap(([, command = "", names = ""]) =>
    names
      .split(",")
      .map((name) => name.trim())
      .filter((name) => /^[A-Za-z0-9][\w./-]*$/.test(name))
      .map((name) => `${name}${command.toLowerCase().includes("class") ? ".cls" : ".sty"}`),
  );
}

const text = (path: string) => readFile(path, "latin1").catch(() => undefined);

/** The files of `first`, which stopped the build, and after them the others that this LaTeX does not have either. */
export async function allLacked({
  main,
  files,
  first,
  find,
  run,
  env,
}: {
  /** The manuscript: a package beside it is the person's own. */
  main: string;
  /** Every file of the manuscript that was read, absolute. */
  files: readonly string[];
  first: readonly string[];
  find: Toolchain["find"];
  run: Toolchain["run"];
  env: Readonly<Record<string, string | undefined>>;
}): Promise<string[]> {
  const kpsewhich = find("kpsewhich");
  if (kpsewhich === undefined) return [...first];
  const folder = dirname(main);
  const lacked = new Set(first);
  const seen = new Set<string>();
  let sources = await Promise.all([main, ...files].map(text));
  for (let round = 0; round < ROUNDS && sources.length > 0; round++) {
    const asked = [...new Set(sources.flatMap((source) => packagesOf(source ?? "")))].filter(
      (name) => !seen.has(name),
    );
    for (const name of asked) seen.add(name);
    const own = await Promise.all(asked.map((name) => text(join(folder, name))));
    const elsewhere = asked.filter((_, i) => own[i] === undefined);
    const found = new Map<string, string>();
    if (elsewhere.length > 0) {
      const looked = await run({
        command: kpsewhich,
        args: elsewhere,
        cwd: folder,
        env,
        timeoutMs: LOOK_MS,
        maxLogBytes: 1024 * 1024,
      });
      // It ends with 1 when one of them is not there, which is the question.
      if (looked.startError !== undefined || looked.timedOut) return [...lacked];
      for (const path of looked.log.split(/\r?\n/))
        if (path !== "") found.set(basename(path), path);
    }
    for (const name of elsewhere) if (!found.has(name)) lacked.add(name);
    sources = [...own, ...(await Promise.all([...found.values()].map(text)))].filter(
      (source) => source !== undefined,
    );
  }
  return [...lacked].slice(0, MAX_LACKED);
}

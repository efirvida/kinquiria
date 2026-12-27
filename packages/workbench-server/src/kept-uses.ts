/**
 * Who uses a kept figure or table, and taking one away (ADR-0067 decision 6): it is deleted from the application alone, and
 * only when nothing in the project names it. What names it is said, so the person can go there first.
 */

import { existsSync } from "node:fs";
import { lstat, readFile, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { isKeptFile, LEGACY_LAYOUT, layoutPath, layoutRelative } from "@kinquiria/core";
import { decodeText } from "@kinquiria/formats";
import { type HeldNote, workspacePath } from "@kinquiria/harness";
import { refusal } from "./errors.js";
import { sha256OfFile } from "./file-io.js";
import { isGenerated, projectFiles } from "./files.js";
import type { Methods } from "./methods.js";
import { keptId, listArtifacts } from "./notebook-notes.js";
import { type Discard, discardTo } from "./trash.js";

type Use = Methods["results.uses"]["result"]["uses"][number];

/** A file of the project over this size is data, not a text that names a result. */
const MAX_BYTES = 20 * 1024 * 1024;
/** The files of the project that name a result, by the end of their name, and what each is called. */
const KINDS: readonly (readonly [RegExp, Use["kind"]])[] = [
  [/\.tex$/i, "manuscript"],
  [/\.canvas$/i, "map"],
  [/\.kqfigure$/i, "figure"],
  [/\.ipynb$/i, "notebook"],
  [/\.(md|markdown|qmd|rmd|txt|py|r|jl|json|ya?ml|toml)$/i, "file"],
];

export interface KeptUsesOptions {
  readonly projectDir: string;
  notes(): readonly HeldNote[];
  /** The claims, drafts too, that rest on each result. */
  claims(): Promise<readonly { readonly id: string; readonly claims: readonly string[] }[]>;
  /** The file is gone. */
  deleted(path: string): void;
  /** Where it goes. Default: it is deleted for good. */
  readonly discard?: Discard;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function createKeptUses(options: KeptUsesOptions) {
  const { projectDir } = options;
  const discard = options.discard ?? discardTo(undefined);

  async function uses({
    path,
  }: Methods["results.uses"]["params"]): Promise<Methods["results.uses"]["result"]> {
    if (!isKeptFile(path)) throw refusal("rejected", "This is not a kept result.");
    const file = basename(path);
    if (!(await lstat(workspacePath(projectDir, path)).catch(() => undefined))?.isFile())
      throw refusal("not_found", "not found");
    const notes = options.notes();
    const about = notes.filter(
      ({ reference }) =>
        (reference.type === "figure" || reference.type === "table") &&
        reference.anchor.artifact === path,
    );
    const record = listArtifacts(projectDir).find((one) => one.file === file);
    const ids = new Set([
      ...about.map(({ reference }) => reference.id),
      ...(record === undefined ? [] : [keptId(record)]),
    ]);
    // Its folder with its name: another file of the project may be called the same.
    const folder = layoutRelative("keptOutputs").split("/").slice(-2).join("/");
    const places = [`${folder}/${file}`, `${LEGACY_LAYOUT.keptOutputs}/${file}`];
    const names = new RegExp(
      `(?<![\\w-])(?:${[...ids, ...places].map(escaped).join("|")})(?![\\w-])`,
    );

    const found: Use[] = [];
    for (const { id, claims } of await options.claims())
      if (ids.has(id)) for (const claim of claims) found.push({ kind: "claim", name: claim });
    for (const note of notes)
      if (about.includes(note) || names.test(`${JSON.stringify(note.reference)}\n${note.body}`))
        found.push({ kind: "note", name: note.reference.title ?? note.reference.id });
    let complete = true;
    for await (const one of projectFiles(projectDir)) {
      if (one === undefined) {
        complete = false;
        break;
      }
      const kind = KINDS.find(([end]) => end.test(one.name))?.[1];
      if (kind === undefined) continue;
      const target = join(projectDir, one.path);
      const stat = await lstat(target).catch(() => undefined);
      if (stat === undefined) continue;
      if (stat.size > MAX_BYTES) {
        if (kind !== "file") complete = false;
        continue;
      }
      const text = await readFile(target).then(
        (bytes) => decodeText(bytes)?.text,
        () => undefined,
      );
      if (text === undefined || !names.test(text)) continue;
      // What the build writes comes from the text that is said already.
      if (await isGenerated(projectDir, one.path, target)) continue;
      found.push({ kind, name: one.path, path: one.path });
    }
    const said = new Set<string>();
    return {
      uses: found.filter(({ kind, name }) => {
        const key = `${kind}\n${name}`;
        return !said.has(key) && said.add(key);
      }),
      ...(complete ? {} : { incomplete: true as const }),
    };
  }

  return {
    uses,
    async delete({
      path,
      revision,
      forGood,
    }: Methods["results.delete"]["params"]): Promise<Methods["results.delete"]["result"]> {
      // Asked again: something may have named it while the question was open.
      if ((await uses({ path })).uses.length > 0)
        throw refusal("conflict", "Something in the project uses this result now.");
      const target = workspacePath(projectDir, path);
      if ((await sha256OfFile(target)) !== revision)
        throw refusal("conflict", "the file changed since it was read");
      await discard(target, forGood);
      // Its record goes with it, so that what is brought back from the trash still says what made it.
      const record = layoutPath(projectDir, "keptOutputRecords", `${basename(path)}.artifact.json`);
      if (existsSync(record)) await discard(record, forGood).catch(() => unlink(record));
      options.deleted(path);
      return {};
    },
  };
}

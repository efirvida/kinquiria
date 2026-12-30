/**
 * Who uses a file of the project; and taking a kept figure or table away (ADR-0067 decision 6): it is deleted from the application alone, and
 * only when nothing in the project names it. What names it is said, so the person can go there first.
 */

import { existsSync } from "node:fs";
import { lstat, readFile, unlink } from "node:fs/promises";
import { basename, join, posix } from "node:path";
import { isKeptFile, LEGACY_LAYOUT, layoutPath, layoutRelative } from "@kinquiria/core";
import { decodeText, graphicFolders, maskHidden } from "@kinquiria/formats";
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

/** A manuscript names these without their ending. */
const BARE = /\.(tex|bib|pdf|png|jpe?g|eps)$/i;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How a text names a file: by its place in the project, or as it is seen from its own folder and from those above it. */
function namesFrom(folder: string, path: string, looks: readonly string[]): string {
  const near = new Set([posix.relative(folder, path)]);
  // The folders where its manuscript looks for figures.
  for (const place of looks)
    if (path.startsWith(`${place}/`)) near.add(path.slice(place.length + 1));
  for (let above = folder; above !== "."; above = posix.dirname(above))
    if (path.startsWith(`${above}/`)) near.add(path.slice(above.length + 1));
  return `(?:(?:\\.{1,2}/)*${escaped(path)}|(?:\\./)?(?:${[...near].map(escaped).join("|")}))`;
}

/** Whether a text in that folder names the file: a longer path that only ends like it is another file. */
function namesFile(
  text: string,
  folder: string,
  path: string,
  kind: Use["kind"],
  looks: readonly string[] = [],
): boolean {
  const bare = kind === "manuscript" ? path.replace(BARE, "") : path;
  // Most texts name nothing like it, and that is seen without an expression.
  if (!text.includes(basename(bare))) return false;
  if (new RegExp(`(?<![\\w./\\\\-])${namesFrom(folder, path, looks)}(?![\\w-]|\\.\\w)`).test(text))
    return true;
  return (
    bare !== path && new RegExp(`[{,]\\s*${namesFrom(folder, bare, looks)}\\s*[,}]`).test(text)
  );
}

const noteUse = ({ name, reference }: HeldNote): Use => ({
  kind: "note",
  name: reference.title ?? reference.id,
  ...(name !== undefined && { path: layoutRelative("notes", name) }),
});

const answer = (found: readonly Use[], complete: boolean): Methods["files.uses"]["result"] => ({
  // Each once, as it was found first.
  uses: found.filter(
    (use, at) => found.findIndex(({ kind, name }) => kind === use.kind && name === use.name) === at,
  ),
  ...(complete ? {} : { incomplete: true }),
});

export function createKeptUses(options: KeptUsesOptions) {
  const { projectDir } = options;
  const discard = options.discard ?? discardTo(undefined);

  /** The files of the project whose text names something. */
  async function filesNaming(
    names: (text: string, folder: string, kind: Use["kind"], looks: readonly string[]) => boolean,
    except?: string,
  ): Promise<{ readonly found: Use[]; readonly complete: boolean }> {
    const read: { use: Use; path: string; target: string; text?: string }[] = [];
    const looks: string[] = [];
    let complete = true;
    for await (const one of projectFiles(projectDir)) {
      if (one === undefined) {
        complete = false;
        break;
      }
      const kind = KINDS.find(([end]) => end.test(one.name))?.[1];
      if (kind === undefined || one.path === except) continue;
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
      if (text === undefined) continue;
      const use: Use = { kind, name: one.path, path: one.path };
      const folder = posix.dirname(one.path);
      if (kind === "manuscript") {
        // Where the figures are looked for is said in one file and holds for its chapters: they are asked when all are read.
        for (const place of graphicFolders(maskHidden(text)))
          looks.push(posix.join(folder, place).replace(/\/$/, ""));
        read.push({ use, path: folder, target, text });
      } else if (names(text, folder, kind, [])) read.push({ use, path: folder, target });
    }
    const found: Use[] = [];
    for (const { use, path, target, text } of read) {
      if (text !== undefined && !names(text, path, use.kind, looks)) continue;
      // What the build writes comes from the text that is said already.
      if (await isGenerated(projectDir, use.name, target)) continue;
      found.push(use);
    }
    return { found, complete };
  }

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
        found.push(noteUse(note));
    const kept = `${layoutRelative("keptOutputs")}/${file}`;
    const files = await filesNaming(
      (text, folder, kind, looks) =>
        names.test(text) ||
        (kind === "manuscript" && looks.length > 0 && namesFile(text, folder, kept, kind, looks)),
    );
    return answer([...found, ...files.found], files.complete);
  }

  /** Any file of the project. */
  async function usesOfFile({
    path,
  }: Methods["files.uses"]["params"]): Promise<Methods["files.uses"]["result"]> {
    if (isKeptFile(path)) return uses({ path });
    if (!(await lstat(workspacePath(projectDir, path)).catch(() => undefined))?.isFile())
      throw refusal("not_found", "not found");
    const made = listArtifacts(projectDir).filter(({ data }) =>
      data?.some((read) => read.path === path),
    );
    const files = new Set(made.map(({ file }) => file));
    const notes = options.notes();
    const about = notes.flatMap(({ reference }) =>
      (reference.type === "figure" || reference.type === "table") &&
      files.has(basename(reference.anchor.artifact))
        ? [reference]
        : [],
    );
    const ids = new Set([...made.map(keptId), ...about.map(({ id }) => id)]);
    // The title that a person gave it, when it has one.
    const titles = new Map(
      about.map(({ title, anchor }) => [
        "artifact" in anchor ? basename(anchor.artifact) : "",
        title,
      ]),
    );
    const found: Use[] = [];
    if (ids.size > 0)
      for (const { id, claims } of await options.claims())
        if (ids.has(id)) for (const claim of claims) found.push({ kind: "claim", name: claim });
    for (const { name, kind, file } of made)
      if (kind !== "text")
        found.push({
          kind: kind === "table" ? "kept_table" : "kept_figure",
          name: titles.get(file) ?? name,
          path: layoutRelative("keptOutputs", file),
        });
    for (const note of notes)
      if (namesFile(note.body, layoutRelative("notes"), path, "note")) found.push(noteUse(note));
    const named = await filesNaming(
      (text, folder, kind, looks) => namesFile(text, folder, path, kind, looks),
      path,
    );
    return answer([...found, ...named.found], named.complete);
  }

  return {
    uses,
    usesOfFile,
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

/**
 * Migrating a project made before ADR-0067 to the layout of the ADR (L6, decision 8).
 *
 * What moves is read from the two tables of `@kinquiria/core` (`LEGACY_LAYOUT` to `ADOPTED_LAYOUT`, entry by
 * entry); there is no second list. Only what the application made moves. A folder the person owns (`analysis/`,
 * `maps/`, the manuscript) is never renamed, and of `artifacts/` only the files the application kept move, also in a
 * project that is of the present layout in everything else (a copy stays when a text of the person names one by its path); the paths that name a moved folder are rewritten where
 * they are kept: the descriptor, the project's library registry, the `file` of a map's note nodes and the relative
 * links and the anchor of a note.
 *
 * `applyMigration` is safe to stop at any point. Before anything moves it writes a journal (the plan and how far it
 * got) and a backup of every file it will rewrite, inside `.kinquiria/migration/`. A move is a rename (a copy that is
 * verified before the original is deleted only across file systems); a step looks at the file system, not at its own
 * memory, to know whether it is done, so a second call finishes what an interrupted one began. A failure undoes what
 * was done and leaves the project as it was; if even that cannot be done the journal stays, the project is still
 * reported as an old one, and the next call continues (or `rollbackMigration` undoes). A destination that exists is
 * never overwritten: it stops the migration before the first move.
 */

import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, posix, relative, resolve } from "node:path";
import {
  ADOPTED_LAYOUT,
  keptOutside,
  LAYOUT_ENTRIES,
  type LayoutEntry,
  LEGACY_LAYOUT,
  layoutRelative,
  MIGRATION_FOLDER,
  MIGRATION_JOURNAL,
  VOCABULARY_ARCHIVE_PREFIX,
} from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { writeWhole } from "@kinquiria/core/write-file";
import { parseDocument } from "yaml";
import { readProject } from "./project.js";

export type MigrationEntry = LayoutEntry | "vocabularyArchive";
export interface MigrationMove {
  readonly entry: MigrationEntry;
  /** Project-relative, with `/`. */
  readonly from: string;
  readonly to: string;
  readonly kind: "folder" | "file";
  /** Files under it (1 for a file). */
  readonly files: number;
  /** A copy goes and the file stays: a text of the person names it by its path. */
  readonly stays?: true;
}
export type RewriteKind = "descriptor" | "registry" | "map" | "note";
export interface MigrationRewrite {
  readonly kind: RewriteKind;
  /** Where the file is before the migration and where it is after it. */
  readonly was: string;
  readonly file: string;
  /** Paths or links changed in it. */
  readonly changes: number;
}
export type BlockerCode = "destination_exists" | "linked" | "no_descriptor" | "unreadable";
export interface MigrationBlocker {
  readonly code: BlockerCode;
  readonly path: string;
  readonly message: string;
}
export interface MigrationPlan {
  readonly version: 1;
  readonly moves: readonly MigrationMove[];
  readonly rewrites: readonly MigrationRewrite[];
  /** Folders removed when the migration leaves them empty (the old application folder). */
  readonly removeIfEmpty: readonly string[];
  /** What is at the project's top level and stays where it is: the person's. */
  readonly untouched: readonly string[];
  /** Files that could not be read to be rewritten; they are left as they are. */
  readonly warnings: readonly { readonly path: string; readonly message: string }[];
  /** Why the migration cannot start; nothing is changed while there is one. */
  readonly blockers: readonly MigrationBlocker[];
  /** An earlier call began and did not finish: this is its plan, which the next call continues. */
  readonly resuming: boolean;
}

/**
 * In the legacy layout the records of kept outputs sat beside the kept files, in the folder the person owns. Only
 * the files of a record are the application's, so only they move: the entries that share a folder with an entry that
 * does not move are listed with the name that is theirs.
 */
const SHARED_FOLDER_FILES: Partial<Record<LayoutEntry, RegExp>> = {
  keptOutputRecords: /\.artifact\.json$/,
};
const SKIPPED_FOLDERS = new Set([".git", "node_modules", "__pycache__", "kq-generated"]);
/** The files of the person that can name a kept file by its path. */
const NAMES_PATHS =
  /\.(tex|sty|cls|bib|md|qmd|rmd|typ|txt|ipynb|py|r|jl|m|sh|json|ya?ml|toml|html)$/i;
const MAX_LOOKED = 8 * 1024 * 1024;
const BACKUP = "backup";
const RECORD = `${MIGRATION_FOLDER}/record.json`;

const at = (root: string, path: string) => join(root, ...path.split("/"));
const look = (path: string): Stats | undefined => {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
};
const isDirectory = (path: string) => look(path)?.isDirectory() === true;
const asFailure = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);

function countFiles(path: string): number {
  const found = look(path);
  if (found === undefined) return 0;
  if (!found.isDirectory()) return 1;
  let total = 0;
  for (const name of readdirSync(path)) total += countFiles(join(path, name));
  return total;
}

/** Files under `dir` (project-relative) whose names pass `wanted`, without following links. */
function walk(
  root: string,
  dir: string,
  wanted: (name: string) => boolean,
  skip: (path: string, name: string) => boolean,
): string[] {
  const found: string[] = [];
  const pending = [dir];
  while (pending.length > 0) {
    const current = pending.pop() as string;
    let names: string[];
    try {
      names = readdirSync(at(root, current === "" ? "." : current));
    } catch {
      continue;
    }
    for (const name of names.sort()) {
      const path = current === "" ? name : `${current}/${name}`;
      const stat = look(at(root, path));
      if (stat === undefined || stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(name) && !skip(path, name)) pending.push(path);
      } else if (wanted(name)) found.push(path);
    }
  }
  return found;
}

/** Where a project-relative path goes: itself, unless it is a moved entry or inside one. */
function pathMapper(moves: readonly MigrationMove[]): (path: string) => string {
  return (path) => {
    for (const move of moves) {
      if (path === move.from) return move.to;
      if (path.startsWith(`${move.from}/`)) return `${move.to}${path.slice(move.from.length)}`;
    }
    return path;
  };
}

interface RewriteContext {
  readonly root: string;
  readonly was: string;
  readonly file: string;
  readonly map: (path: string) => string;
}
interface Rewritten {
  readonly text: string;
  readonly changes: number;
}

/** A stored path, relative to `base` or absolute, mapped when it names a moved entry inside the project. */
function mapStored(
  context: RewriteContext,
  value: string,
  base: { readonly was: string; readonly now: string },
): string {
  const roots = [context.root];
  try {
    roots.push(realpathSync(context.root));
  } catch {
    /* A root that cannot be resolved is compared as given. */
  }
  const absolute = isAbsolute(value) ? resolve(value) : resolve(base.was, value);
  for (const root of roots) {
    const inside = slashed(relative(root, absolute));
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) continue;
    const mapped = context.map(inside);
    if (mapped === inside) return value;
    const target = at(root, mapped);
    return isAbsolute(value) ? target : slashed(relative(base.now, target));
  }
  return value;
}

function rewriteDescriptor(text: string, context: RewriteContext): Rewritten {
  const document = parseDocument(text);
  if (document.errors.length > 0)
    throw new Error(`the descriptor cannot be read: ${document.errors[0]?.message}`);
  const base = { was: context.root, now: context.root };
  let changes = 0;
  const change = (keys: (string | number)[]) => {
    const value = document.getIn(keys);
    if (typeof value !== "string") return;
    const mapped = mapStored(context, value, base);
    if (mapped === value) return;
    document.setIn(keys, mapped);
    changes++;
  };
  const data = document.toJS() as {
    locations?: Record<string, unknown>;
    libraries?: unknown[];
  } | null;
  for (const name of Object.keys(data?.locations ?? {})) change(["locations", name, "path"]);
  for (let index = 0; index < (data?.libraries?.length ?? 0); index++)
    change(["libraries", index, "root"]);
  return { text: changes === 0 ? text : document.toString({ lineWidth: 100 }), changes };
}

/** JSON written the way it was: its indentation and its final newline. */
function jsonLike(original: string, value: unknown, fallbackIndent: string | number): string {
  const indent = /^\{\r?\n([ \t]+)"/.exec(original)?.[1] ?? fallbackIndent;
  return `${JSON.stringify(value, null, indent)}${original.endsWith("\n") ? "\n" : ""}`;
}

function rewriteRegistry(text: string, context: RewriteContext): Rewritten {
  const value = JSON.parse(text) as { libraries?: { root?: unknown }[] };
  const base = {
    was: dirname(at(context.root, context.was)),
    now: dirname(at(context.root, context.file)),
  };
  let changes = 0;
  for (const entry of value.libraries ?? []) {
    if (typeof entry.root !== "string") continue;
    const mapped = mapStored(context, entry.root, base);
    if (mapped === entry.root) continue;
    entry.root = mapped;
    changes++;
  }
  return { text: changes === 0 ? text : jsonLike(text, value, 2), changes };
}

function rewriteMap(text: string, context: RewriteContext): Rewritten {
  const value = JSON.parse(text) as { nodes?: { type?: unknown; file?: unknown }[] };
  let changes = 0;
  for (const node of Array.isArray(value.nodes) ? value.nodes : []) {
    if (node.type !== "file" || typeof node.file !== "string") continue;
    const mapped = context.map(posix.normalize(node.file));
    if (mapped === posix.normalize(node.file)) continue;
    node.file = mapped;
    changes++;
  }
  return { text: changes === 0 ? text : jsonLike(text, value, "\t"), changes };
}

const LINK = /(\]\(\s*)([^)\s]+)((?:\s+"[^"]*")?\s*\))|^(\s*\[[^\]]+\]:\s*)(\S+)/gm;
const isRelativeLink = (target: string) =>
  target !== "" && !/^([a-z][a-z0-9+.-]*:|#|\/|<)/i.test(target);

/** A note's relative links keep pointing at the same files from the note's new place. */
function rewriteNote(text: string, context: RewriteContext): Rewritten {
  const was = posix.dirname(context.was);
  const now = posix.dirname(context.file);
  let changes = 0;
  const target = (raw: string): string => {
    if (!isRelativeLink(raw)) return raw;
    const cut = raw.search(/[#?]/);
    const [path, tail] = cut < 0 ? [raw, ""] : [raw.slice(0, cut), raw.slice(cut)];
    const encoded = path.includes("%");
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return raw;
    }
    const resolved = posix.normalize(posix.join(was, decoded));
    if (resolved.startsWith("..")) return raw;
    const next = posix.relative(now, context.map(resolved));
    if (next === posix.normalize(decoded)) return raw;
    changes++;
    return `${encoded ? encodeURI(next) : next}${tail}`;
  };
  const out = text.replace(LINK, (whole, open, inline, close, definition, definitionTarget) =>
    inline === undefined
      ? `${definition}${target(definitionTarget)}`
      : `${open}${target(inline)}${close}`,
  );
  // The anchor of a note about a kept figure or table names the file, on one line of the head of the note.
  const anchored = out.replace(
    /^(anchor: \{.*"artifact":")([^"]+)"/m,
    (whole, before: string, path: string) => {
      const mapped = context.map(path);
      if (mapped === path) return whole;
      changes++;
      return `${before}${mapped}"`;
    },
  );
  return { text: changes === 0 ? text : anchored, changes };
}

const TRANSFORMS: Record<RewriteKind, (text: string, context: RewriteContext) => Rewritten> = {
  descriptor: rewriteDescriptor,
  registry: rewriteRegistry,
  map: rewriteMap,
  note: rewriteNote,
};

const isAdopted = (root: string) => look(at(root, ADOPTED_LAYOUT.projectFile))?.isFile() === true;

/** The kept files that a text, a notebook or a script of the person names by their path: moving one would break it. */
function namedByThePerson(root: string, names: readonly string[]): Set<string> {
  const named = new Set<string>();
  if (names.length === 0) return named;
  const files = walk(
    root,
    "",
    (name) => NAMES_PATHS.test(name),
    (_, name) => name.startsWith("."),
  );
  for (const path of files) {
    // The notes of the layout before ADR-0067 are not hidden, and their links are written again.
    if (!isAdopted(root) && path.startsWith(`${LEGACY_LAYOUT.notes}/`)) continue;
    if (path.startsWith(`${LEGACY_LAYOUT.keptOutputRecords}/`) && path.endsWith(".artifact.json"))
      continue;
    const file = at(root, path);
    if ((look(file)?.size ?? 0) > MAX_LOOKED) continue;
    const text = readFileSync(file, "utf8");
    for (const name of names)
      if (text.includes(`${LEGACY_LAYOUT.keptOutputs}/${name}`)) named.add(name);
  }
  return named;
}

function movesOf(root: string, blockers: MigrationBlocker[]): MigrationMove[] {
  const moves: MigrationMove[] = [];
  const add = (entry: MigrationEntry, from: string, to: string) => {
    const found = look(at(root, from));
    if (found === undefined) return;
    if (found.isSymbolicLink()) {
      blockers.push({
        code: "linked",
        path: from,
        message: `${from} is a link, and the application does not move links.`,
      });
      return;
    }
    moves.push({
      entry,
      from,
      to,
      kind: found.isDirectory() ? "folder" : "file",
      files: countFiles(at(root, from)),
    });
  };
  const kept = keptOutside(root);
  const named = namedByThePerson(root, kept);
  for (const name of kept) {
    const before = moves.length;
    add("keptOutputs", `${LEGACY_LAYOUT.keptOutputs}/${name}`, layoutRelative("keptOutputs", name));
    const added = moves[before];
    if (added !== undefined && named.has(name)) moves[before] = { ...added, stays: true };
  }
  // A project of the present layout has nothing else to move: a folder called `notes` or `library` there is the person's.
  if (isAdopted(root)) return moves;
  for (const entry of LAYOUT_ENTRIES) {
    const from = LEGACY_LAYOUT[entry];
    const to = ADOPTED_LAYOUT[entry];
    if (entry === "applicationFolder" || entry === "keptOutputs" || from === to) continue;
    const names = SHARED_FOLDER_FILES[entry];
    if (names === undefined) {
      add(entry, from, to);
      continue;
    }
    if (!isDirectory(at(root, from))) continue;
    for (const name of readdirSync(at(root, from)).sort())
      if (names.test(name)) add(entry, `${from}/${name}`, `${to}/${name}`);
  }
  // What else sits in the old application folder is the application's too: it moves under the new one.
  const hidden = LEGACY_LAYOUT.applicationFolder;
  if (isDirectory(at(root, hidden)))
    for (const name of readdirSync(at(root, hidden)).sort())
      if (!moves.some((move) => move.from === `${hidden}/${name}`))
        add(
          "applicationFolder",
          `${hidden}/${name}`,
          `${ADOPTED_LAYOUT.applicationFolder}/${name}`,
        );
  // The archive the old vocabulary clean-up made at the root.
  for (const name of readdirSync(root).sort())
    if (name.startsWith(VOCABULARY_ARCHIVE_PREFIX) && isDirectory(at(root, name)))
      add("vocabularyArchive", name, `${ADOPTED_LAYOUT.applicationFolder}/${name}`);
  // The descriptor goes last: until it is in place the folder is still an old project to anything that looks.
  return moves.sort(
    (a, b) => Number(a.entry === "projectFile") - Number(b.entry === "projectFile"),
  );
}

function rewritesOf(
  root: string,
  moves: readonly MigrationMove[],
  warnings: { path: string; message: string }[],
  blockers: MigrationBlocker[],
): MigrationRewrite[] {
  const map = pathMapper(moves);
  const rewrites: MigrationRewrite[] = [];
  const consider = (kind: RewriteKind, was: string) => {
    const context: RewriteContext = { root, was, file: map(was), map };
    try {
      const { changes } = TRANSFORMS[kind](readFileSync(at(root, was), "utf8"), context);
      if (changes > 0) rewrites.push({ kind, was, file: context.file, changes });
    } catch (failure) {
      // A descriptor that cannot be read stops the migration; a map or a note is the person's, left as it is.
      if (kind === "descriptor")
        blockers.push({
          code: "unreadable",
          path: was,
          message: `${was} cannot be read: ${asFailure(failure)}`,
        });
      else warnings.push({ path: was, message: asFailure(failure) });
    }
  };
  const adopted = isAdopted(root);
  if (!adopted && look(at(root, LEGACY_LAYOUT.projectFile))?.isFile())
    consider("descriptor", LEGACY_LAYOUT.projectFile);
  if (!adopted && look(at(root, LEGACY_LAYOUT.libraryRegistry))?.isFile())
    consider("registry", LEGACY_LAYOUT.libraryRegistry);
  // Maps are the person's: found anywhere but in a hidden folder or in what the application keeps (it is moving).
  const kept = new Set(moves.filter((move) => move.kind === "folder").map((move) => move.from));
  for (const path of walk(
    root,
    "",
    (name) => name.toLowerCase().endsWith(".canvas"),
    (path, name) => name.startsWith(".") || kept.has(path),
  ))
    consider("map", path);
  const notes = (adopted ? ADOPTED_LAYOUT : LEGACY_LAYOUT).notes;
  if (isDirectory(at(root, notes)))
    for (const path of walk(
      root,
      notes,
      (name) => name.toLowerCase().endsWith(".md"),
      () => false,
    ))
      consider("note", path);
  return rewrites;
}

interface Journal {
  readonly version: 1;
  readonly startedAt: string;
  /** The move being copied across file systems when the process stopped, if any. */
  current?: number;
  readonly plan: MigrationPlan;
}

const journalFile = (root: string) => at(root, MIGRATION_JOURNAL);
function readJournal(root: string): Journal | undefined {
  try {
    return JSON.parse(readFileSync(journalFile(root), "utf8")) as Journal;
  } catch {
    return undefined;
  }
}
const writeJournal = (root: string, journal: Journal) =>
  writeWhole(journalFile(root), `${JSON.stringify(journal, null, 2)}\n`);

/** What migrating the project at `root` would do. Reads the project, writes nothing. */
export function planMigration(root: string): MigrationPlan {
  const journal = readJournal(root);
  if (journal !== undefined) return { ...journal.plan, resuming: true, blockers: [] };
  const blockers: MigrationBlocker[] = [];
  const warnings: { path: string; message: string }[] = [];
  for (const folder of [LEGACY_LAYOUT.applicationFolder, ADOPTED_LAYOUT.applicationFolder]) {
    const found = look(at(root, folder));
    if (found !== undefined && !found.isDirectory())
      blockers.push({
        code: "linked",
        path: folder,
        message: `${folder} is a link or a file, and the application's folder cannot be one.`,
      });
  }
  // A project that is already migrated has no legacy descriptor and nothing to do: that is not a blocker.
  if (
    look(at(root, LEGACY_LAYOUT.projectFile))?.isFile() !== true &&
    look(at(root, ADOPTED_LAYOUT.projectFile))?.isFile() !== true
  )
    blockers.push({
      code: "no_descriptor",
      path: LEGACY_LAYOUT.projectFile,
      message: `There is no ${LEGACY_LAYOUT.projectFile} to migrate.`,
    });
  const moves = movesOf(root, blockers);
  for (const move of moves)
    if (look(at(root, move.to)) !== undefined || move.to === MIGRATION_FOLDER)
      blockers.push({
        code: "destination_exists",
        path: move.to,
        message: `${move.to} already exists, and nothing is overwritten.`,
      });
  const rewrites = rewritesOf(root, moves, warnings, blockers);
  const moved = new Set(moves.filter((move) => !move.from.includes("/")).map((move) => move.from));
  // A folder that the moves leave empty goes with them.
  const emptied = moves.some((move) => move.entry === "keptOutputs")
    ? [LEGACY_LAYOUT.keptOutputs]
    : [];
  const untouched = readdirSync(root)
    .filter(
      (name) =>
        !moved.has(name) &&
        name !== LEGACY_LAYOUT.applicationFolder &&
        name !== ADOPTED_LAYOUT.applicationFolder,
    )
    .sort();
  return {
    version: 1,
    moves,
    rewrites,
    removeIfEmpty: [LEGACY_LAYOUT.applicationFolder, ...emptied],
    untouched,
    warnings,
    blockers,
    resuming: false,
  };
}

export interface MigrationOptions {
  readonly now?: () => Date;
  /** The rename the moves use; tests replace it to stop the migration at a chosen step. */
  readonly rename?: (from: string, to: string) => void;
}
export type MigrationResult =
  | { readonly ok: true; readonly moved: number; readonly rewritten: number }
  | { readonly ok: false; readonly code: "blocked"; readonly blockers: readonly MigrationBlocker[] }
  | {
      readonly ok: false;
      readonly code: "failed";
      readonly message: string;
      /** Whether the project is as it was. When not, its journal is kept and the next call continues. */
      readonly rolledBack: boolean;
    };

function digestOf(path: string): string {
  const found = lstatSync(path);
  if (found.isSymbolicLink()) return `l:${readlinkSync(path)}`;
  if (found.isDirectory())
    return `d:${createHash("sha256")
      .update(
        readdirSync(path)
          .sort()
          .map((name) => `${name}\0${digestOf(join(path, name))}`)
          .join("\n"),
      )
      .digest("hex")}`;
  return `f:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
}

/** Across file systems a rename is not possible: copy, check the copy, then delete the original. */
function copyAcross(from: string, to: string): void {
  cpSync(from, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
  if (digestOf(from) !== digestOf(to)) {
    rmSync(to, { recursive: true, force: true });
    throw new Error(`the copy of ${from} is not the same as the original`);
  }
  rmSync(from, { recursive: true, force: true });
}

function relocate(
  root: string,
  from: string,
  to: string,
  journal: Journal,
  index: number,
  rename: (from: string, to: string) => void,
): void {
  const source = at(root, from);
  const target = at(root, to);
  mkdirSync(dirname(target), { recursive: true });
  try {
    rename(source, target);
  } catch (failure) {
    if ((failure as NodeJS.ErrnoException).code !== "EXDEV") throw failure;
    journal.current = index;
    writeJournal(root, journal);
    copyAcross(source, target);
    delete journal.current;
    writeJournal(root, journal);
  }
}

const backupOf = (root: string, was: string) => at(root, `${MIGRATION_FOLDER}/${BACKUP}/${was}`);

/** Remove `dir` and its parents inside the application's folder while they are empty. */
function pruneEmpty(root: string, dir: string): void {
  const hidden = ADOPTED_LAYOUT.applicationFolder;
  for (let path = dir; path === hidden || path.startsWith(`${hidden}/`); path = posix.dirname(path))
    try {
      rmdirSync(at(root, path));
    } catch {
      return;
    }
}

function undo(root: string, journal: Journal, rename: (from: string, to: string) => void): void {
  const { moves, rewrites } = journal.plan;
  for (const rewrite of rewrites) {
    const backup = backupOf(root, rewrite.was);
    if (!existsSync(backup)) continue;
    const place = existsSync(at(root, rewrite.file)) ? rewrite.file : rewrite.was;
    if (existsSync(at(root, place))) writeWhole(at(root, place), readFileSync(backup, "utf8"));
  }
  for (let index = moves.length - 1; index >= 0; index--) {
    const move = moves[index] as MigrationMove;
    const there = look(at(root, move.to)) !== undefined;
    const home = look(at(root, move.from)) !== undefined;
    if (move.stays === true) {
      if (there && home) rmSync(at(root, move.to), { force: true });
    } else if (there && home) {
      // Both exist only when a copy across file systems stopped halfway: the half is ours.
      if (journal.current !== index)
        throw new Error(`${move.from} and ${move.to} both exist; nothing was removed`);
      rmSync(at(root, move.to), { recursive: true, force: true });
    } else if (there) relocate(root, move.to, move.from, journal, index, rename);
    // The folders the move made on the way in are empty now: they were not there before.
    pruneEmpty(root, posix.dirname(move.to));
  }
  rmSync(at(root, MIGRATION_FOLDER), { recursive: true, force: true });
  pruneEmpty(root, ADOPTED_LAYOUT.applicationFolder);
}

/** Put an interrupted migration back as it was. Returns whether it could. */
export function rollbackMigration(root: string, options: MigrationOptions = {}): boolean {
  const journal = readJournal(root);
  if (journal === undefined) return true;
  try {
    undo(root, journal, options.rename ?? renameSync);
    return true;
  } catch {
    return false;
  }
}

function carryOut(
  root: string,
  journal: Journal,
  options: Required<MigrationOptions>,
): { moved: number; rewritten: number } {
  const { moves, rewrites, removeIfEmpty } = journal.plan;
  const map = pathMapper(moves);
  // Backups first: a rewrite is computed from the file as it was, so doing it twice gives the same file.
  for (const rewrite of rewrites) {
    const backup = backupOf(root, rewrite.was);
    if (existsSync(backup)) continue;
    mkdirSync(dirname(backup), { recursive: true });
    writeFileSync(backup, readFileSync(at(root, rewrite.was)));
  }
  moves.forEach((move, index) => {
    const there = look(at(root, move.to)) !== undefined;
    const home = look(at(root, move.from)) !== undefined;
    if (move.stays === true) {
      const [from, to] = [at(root, move.from), at(root, move.to)];
      if (!home) throw new Error(`${move.from} is gone`);
      // A copy stopped halfway is ours: before the migration there was nothing there.
      if (there && digestOf(from) === digestOf(to)) return;
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to);
      if (digestOf(from) !== digestOf(to))
        throw new Error(`the copy of ${move.from} is not the same as the original`);
      return;
    }
    if (there && home) {
      if (journal.current !== index)
        throw new Error(`${move.to} appeared while the migration was running`);
      rmSync(at(root, move.to), { recursive: true, force: true });
    } else if (there)
      return; // done by an earlier call
    else if (!home) throw new Error(`${move.from} is gone`);
    relocate(root, move.from, move.to, journal, index, options.rename);
  });
  for (const rewrite of rewrites) {
    const original = readFileSync(backupOf(root, rewrite.was), "utf8");
    const { text } = TRANSFORMS[rewrite.kind](original, {
      root,
      was: rewrite.was,
      file: rewrite.file,
      map,
    });
    const target = at(root, rewrite.file);
    if (!existsSync(target) || readFileSync(target, "utf8") !== text) writeWhole(target, text);
  }
  for (const folder of removeIfEmpty)
    try {
      rmdirSync(at(root, folder));
    } catch {
      /* Not empty or not there: nothing to remove. */
    }
  // What the migration says it did is checked before it says so.
  for (const move of moves)
    if (
      look(at(root, move.to)) === undefined ||
      (look(at(root, move.from)) !== undefined) !== (move.stays === true)
    )
      throw new Error(`${move.from} did not arrive at ${move.to}`);
  readProject(root);
  for (const rewrite of rewrites)
    if (rewrite.kind === "map") JSON.parse(readFileSync(at(root, rewrite.file), "utf8"));
  writeWhole(
    at(root, RECORD),
    `${JSON.stringify(
      {
        version: 1,
        migratedAt: options.now().toISOString(),
        startedAt: journal.startedAt,
        moves: moves.map(({ entry, from, to, files }) => ({ entry, from, to, files })),
        rewrites,
        backup: `${MIGRATION_FOLDER}/${BACKUP}`,
      },
      null,
      2,
    )}\n`,
  );
  return { moved: moves.length, rewritten: rewrites.length };
}

/**
 * Migrate the project at `root`, or finish a migration that was interrupted. When it cannot finish, the project
 * is put back as it was and the answer says so.
 */
export function applyMigration(root: string, options: MigrationOptions = {}): MigrationResult {
  const settled: Required<MigrationOptions> = {
    now: options.now ?? (() => new Date()),
    rename: options.rename ?? renameSync,
  };
  let journal = readJournal(root);
  if (journal === undefined) {
    const plan = planMigration(root);
    if (plan.blockers.length > 0) return { ok: false, code: "blocked", blockers: plan.blockers };
    // Nothing to move or rewrite: a second call after a migration finished.
    if (plan.moves.length === 0 && plan.rewrites.length === 0)
      return { ok: true, moved: 0, rewritten: 0 };
    journal = { version: 1, startedAt: settled.now().toISOString(), plan };
    try {
      mkdirSync(at(root, MIGRATION_FOLDER), { recursive: true });
      writeJournal(root, journal);
    } catch (failure) {
      rmSync(at(root, MIGRATION_FOLDER), { recursive: true, force: true });
      pruneEmpty(root, ADOPTED_LAYOUT.applicationFolder);
      return { ok: false, code: "failed", message: asFailure(failure), rolledBack: true };
    }
  }
  try {
    const done = carryOut(root, journal, settled);
    unlinkSync(journalFile(root));
    return { ok: true, ...done };
  } catch (failure) {
    let rolledBack = false;
    try {
      undo(root, journal, settled.rename);
      rolledBack = true;
    } catch {
      /* The journal stays: the next call continues, or undoes. */
    }
    return { ok: false, code: "failed", message: asFailure(failure), rolledBack };
  }
}

/** What the person is told before confirming (the renderer shows it as it is). */
export interface MigrationSummary {
  readonly resuming: boolean;
  readonly moves: readonly {
    readonly label: string;
    readonly from: string;
    readonly to: string;
    readonly files: number;
  }[];
  readonly rewrites: readonly {
    readonly label: string;
    readonly files: number;
    readonly changes: number;
  }[];
  readonly untouched: readonly string[];
  readonly warnings: readonly { readonly path: string; readonly message: string }[];
  readonly blockers: readonly MigrationBlocker[];
}

const MOVE_LABELS: Record<MigrationEntry, string> = {
  applicationFolder: "Settings and searches",
  projectFile: "Description of the project",
  ledger: "Claims and checks",
  defaultLibrary: "Library",
  notes: "Notes",
  proposals: "Proposals",
  comments: "Comments on the manuscripts",
  history: "Versions of the texts",
  originals: "Files kept as they came",
  cameFrom: "Where the copied files came from",
  resultsCheck: "The last check of the kept results",
  proofs: "The last check of the proofs",
  equationTies: "The theorem of each equation",
  studyPlan: "The plan of the study",
  reading: "What is to read, and what was taken from it",
  columns: "What the columns of the tables are",
  deposit: "The package to deposit",
  submission: "Checks before submitting",
  vocabulary: "Keyword records",
  librarySelection: "Library selection",
  libraryRegistry: "Settings and searches",
  discover: "Settings and searches",
  keywords: "Settings and searches",
  selection: "Settings and searches",
  retrieval: "Settings and searches",
  imports: "Settings and searches",
  sessions: "Settings and searches",
  reviews: "Reviews",
  sentCopies: "Reviews",
  reviewCopy: "Reviews",
  build: "Settings and searches",
  settings: "Settings and searches",
  notebookPermissions: "Settings and searches",
  scriptRuns: "Settings and searches",
  renames: "Settings and searches",
  endedWork: "Settings and searches",
  scriptSettings: "Settings and searches",
  jobs: "Settings and searches",
  environment: "Settings and searches",
  environmentCopy: "Settings and searches",
  packageProposals: "Settings and searches",
  citationKeys: "Settings and searches",
  projectIndex: "Settings and searches",
  keptOutputs: "Kept outputs",
  keptOutputRecords: "Records of kept outputs",
  vocabularyArchive: "Keyword archive",
};
const REWRITE_LABELS: Record<RewriteKind, string> = {
  descriptor: "Folders in the description",
  registry: "Folders of the libraries",
  map: "Links to notes in maps",
  note: "Figures in notes",
};

export function describeMigration(plan: MigrationPlan): MigrationSummary {
  const groups = new Map<string, MigrationMove[]>();
  for (const move of plan.moves)
    groups.set(MOVE_LABELS[move.entry], [...(groups.get(MOVE_LABELS[move.entry]) ?? []), move]);
  const hidden = `${LEGACY_LAYOUT.applicationFolder}/`;
  // The kept files are moved one by one, because the rest of their folder is the person's; they are said as one place.
  const places = (group: readonly MigrationMove[], side: "from" | "to") =>
    [
      ...new Set(
        group.map((move) =>
          move.entry === "keptOutputs" ? posix.dirname(move[side]) : move[side],
        ),
      ),
    ].join(", ");
  const moves = [...groups].map(([label, group]) => {
    const inside = group.every((move) => move.from.startsWith(hidden));
    return {
      label,
      from: inside ? LEGACY_LAYOUT.applicationFolder : places(group, "from"),
      to: inside ? ADOPTED_LAYOUT.applicationFolder : places(group, "to"),
      files: group.reduce((sum, move) => sum + move.files, 0),
    };
  });
  const rewrites = (Object.keys(REWRITE_LABELS) as RewriteKind[]).flatMap((kind) => {
    const group = plan.rewrites.filter((rewrite) => rewrite.kind === kind);
    return group.length === 0
      ? []
      : [
          {
            label: REWRITE_LABELS[kind],
            files: group.length,
            changes: group.reduce((sum, rewrite) => sum + rewrite.changes, 0),
          },
        ];
  });
  return {
    resuming: plan.resuming,
    moves,
    rewrites,
    untouched: plan.untouched,
    warnings: plan.warnings,
    blockers: plan.blockers,
  };
}

/**
 * The project's viewer associations (ADR-0060 §3, ADR-0025): the optional `viewers` key of `project.yaml`, a list of
 * `{ glob, viewer }` where the first match wins, and `locations.manuscript`, whose file opens in the manuscript viewer.
 *
 * Reading goes through the harness's `readProject`, so unknown keys survive and a broken file is a problem to report.
 * Writing never serialises the whole file: it replaces the text of the `viewers` key and nothing else, so every comment,
 * quote, blank line and line ending outside that key stays as the person wrote it. The candidate is parsed in a scratch
 * folder first and must equal the old document everywhere but `viewers`; otherwise the file is left untouched.
 */
import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { type Association, compileGlob } from "@kinquiria/formats";
import { readProject } from "@kinquiria/harness";
import type { DocumentService } from "./documents.js";
import { InvalidParams, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

export interface ViewerSettings {
  readonly associations: Association[];
  /** The project-relative path `locations.manuscript` names, when it is a path inside the project. */
  readonly manuscriptMain?: string;
  /** The project-relative path each of `locations` names, by name: where a new thing is made by default (ADR-0067 d.5). */
  readonly locationPaths: Readonly<Record<string, string>>;
  /** What in `project.yaml` could not be used, in words. Never thrown. */
  readonly problems: string[];
}

const MAX_ASSOCIATIONS = 200;
const VIEWER_ID = /^[a-z][a-z0-9-]*$/;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The associations and the manuscript's main file of the project. A broken file gives a problem and no associations. */
export function readViewerSettings(projectDir: string): ViewerSettings {
  let descriptor: ReturnType<typeof readProject>;
  try {
    descriptor = readProject(projectDir);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      associations: [],
      locationPaths: {},
      problems: [reason.split("\n")[0]?.slice(0, 200) ?? layoutRelative("projectFile")],
    };
  }
  const problems: string[] = [];
  const associations: Association[] = [];
  const listed = descriptor?.viewers;
  if (listed !== undefined) {
    if (!Array.isArray(listed))
      problems.push("project.yaml: viewers must be a list of { glob, viewer }");
    else
      for (const [index, entry] of listed.entries()) {
        if (
          !record(entry) ||
          typeof entry.glob !== "string" ||
          typeof entry.viewer !== "string" ||
          entry.viewer === ""
        )
          problems.push(`project.yaml: viewers[${index}] needs a glob and a viewer`);
        else associations.push({ glob: entry.glob, viewer: entry.viewer });
      }
  }
  const locationPaths: Record<string, string> = {};
  for (const [name, location] of Object.entries(descriptor?.locations ?? {})) {
    const clean = typeof location?.path === "string" ? cleanPath(location.path) : undefined;
    if (clean !== undefined) locationPaths[name] = clean;
  }
  const main = locationPaths.manuscript;
  return {
    associations,
    ...(main === undefined ? {} : { manuscriptMain: main }),
    locationPaths,
    problems,
  };
}

const cleanPath = (path: string): string | undefined => {
  if (path.trim() === "" || path.includes("\0") || path.startsWith("/") || /^[a-z]:/i.test(path))
    return undefined;
  const clean = posix.normalize(path.replaceAll("\\", "/")).replace(/\/+$/, "");
  return clean === "" || clean === "." || clean.startsWith("../") || clean === ".."
    ? undefined
    : clean;
};

const lineBounds = (text: string): { start: number; end: number }[] => {
  const lines: { start: number; end: number }[] = [];
  let start = 0;
  while (start < text.length) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? text.length : nl + 1;
    lines.push({ start, end });
    start = end;
  }
  return lines;
};

/** The `viewers` key of a text: where it starts and ends, the block being its line and the indented or `-` lines after it. */
function locateKey(text: string): { start: number; end: number } | undefined {
  const lines = lineBounds(text);
  const at = lines.findIndex(({ start, end }) => /^viewers[ \t]*:/.test(text.slice(start, end)));
  const first = lines[at];
  if (first === undefined) return undefined;
  let end = first.end;
  for (const line of lines.slice(at + 1)) {
    const row = text.slice(line.start, line.end);
    if (/^[ \t]+\S/.test(row) || /^-(\s|$)/.test(row)) end = line.end;
    else if (/^\s*$/.test(row)) continue;
    else break;
  }
  return { start: first.start, end };
}

const entriesOf = (descriptor: ReturnType<typeof readProject>): Record<string, unknown>[] => {
  const listed = descriptor?.viewers;
  if (listed === undefined) return [];
  if (!Array.isArray(listed) || !listed.every(record))
    throw refusal(
      "rejected",
      "the viewers key of project.yaml is not a list of entries; fix it by hand first",
    );
  return listed.map((entry) => ({ ...entry }));
};

/** JSON strings and numbers are valid YAML flow scalars, so every value is written in that form. */
const blockOf = (entries: readonly Record<string, unknown>[], eol: string): string => {
  const rows = ["viewers:"];
  for (const entry of entries) {
    const keys = Object.keys(entry);
    keys.forEach((key, index) => {
      rows.push(`${index === 0 ? "  - " : "    "}${key}: ${JSON.stringify(entry[key])}`);
    });
  }
  return rows.map((row) => `${row}${eol}`).join("");
};

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function createViewerSettings(options: {
  readonly projectDir: string;
  readonly documents: DocumentService;
}) {
  const file = layoutPath(options.projectDir, "projectFile");

  /** `project.viewers.set`: add (at the front, so the newest choice wins), change, or remove one association. */
  async function set(
    params: Methods["project.viewers.set"]["params"],
  ): Promise<Methods["project.viewers.set"]["result"]> {
    const removing = params.remove === true;
    if (removing === (params.viewer !== undefined))
      throw new InvalidParams("give either `viewer` or `remove: true`");
    const glob = compileGlob(params.glob);
    if (!glob.ok) throw new InvalidParams(`glob: ${glob.problem}`);
    if (params.viewer !== undefined && !VIEWER_ID.test(params.viewer))
      throw new InvalidParams("viewer: a lower-case id such as `markdown`");

    const stat = await lstat(file).catch(() => undefined);
    if (stat === undefined) throw refusal("rejected", "the project has no project.yaml");
    if (!stat.isFile()) throw refusal("rejected", "project.yaml must be a regular file");
    const bytes = await readFile(file);
    const text = bytes.toString("utf8");
    let before: ReturnType<typeof readProject>;
    try {
      before = readProject(options.projectDir);
    } catch (error) {
      const reason = error instanceof Error ? error.message.split("\n")[0] : "it does not parse";
      throw refusal("rejected", "project.yaml is not changed: {reason}", {
        reason: String(reason),
      });
    }
    const entries = entriesOf(before);
    const index = entries.findIndex((entry) => entry.glob === params.glob);
    if (removing) {
      if (index === -1) return {};
      entries.splice(index, 1);
    } else if (index === -1) {
      if (entries.length >= MAX_ASSOCIATIONS)
        throw refusal("rejected", "at most {max} associations", { max: MAX_ASSOCIATIONS });
      entries.unshift({ glob: params.glob, viewer: params.viewer });
    } else {
      if (entries[index]?.viewer === params.viewer) return {};
      entries[index] = { ...entries[index], viewer: params.viewer };
    }

    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const found = locateKey(text);
    const block = entries.length === 0 ? "" : blockOf(entries, eol);
    let next: string;
    if (found !== undefined) next = text.slice(0, found.start) + block + text.slice(found.end);
    else if (before?.viewers !== undefined)
      throw refusal(
        "rejected",
        "the viewers key of project.yaml is written in a form this app does not edit",
      );
    else next = text + (text === "" || text.endsWith("\n") ? "" : eol) + block;

    await verify(next, before, entries);
    const revision = options.documents.revisionOf(bytes);
    await options.documents.commit({
      rel: layoutRelative("projectFile"),
      target: file,
      bytes: Buffer.from(next, "utf8"),
      baseRevision: revision,
      limit: 8 * 1024 * 1024,
      tooLarge: () => refusal("rejected", "project.yaml is too large"),
    });
    return {};
  }

  /** The candidate must parse, keep everything but `viewers` as it was, and carry the new list. */
  async function verify(
    next: string,
    before: ReturnType<typeof readProject>,
    entries: readonly Record<string, unknown>[],
  ) {
    const scratch = await mkdtemp(join(tmpdir(), "kq-project-"));
    try {
      const staged = layoutPath(scratch, "projectFile");
      await mkdir(dirname(staged), { recursive: true });
      await writeFile(staged, next);
      const after = existsSync(staged) ? readProject(scratch) : undefined;
      const rest = (descriptor: object | undefined) => {
        const { viewers: _dropped, ...others } = (descriptor ?? {}) as Record<string, unknown>;
        return others;
      };
      const expected = entries.length === 0 ? undefined : entries;
      if (!sameJson(rest(before), rest(after)) || !sameJson(after?.viewers, expected))
        throw new Error("the edited project.yaml does not read back the same");
    } catch {
      throw refusal("rejected", "project.yaml could not be edited safely; it is unchanged");
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  return { set };
}

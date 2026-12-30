/**
 * Which viewer opens a file (ADR-0060 §3, ADR-0025): the project's own associations first, then the
 * main manuscript named by `locations.manuscript`, then the code's defaults by format. Pure: the
 * server reads `project.yaml` and passes the list in; the renderer uses the same ids.
 */
import { FORMAT_IDS, type FormatId, formatOf, isTextFormat } from "./formats.js";

/** One line of the `viewers` key of `project.yaml`. */
export interface Association {
  readonly glob: string;
  readonly viewer: string;
}

/** The viewer a format opens in when nothing says otherwise. These live in code, never in the file. */
export const DEFAULT_VIEWERS: Readonly<Record<FormatId, string>> = {
  text: "text",
  markdown: "markdown",
  latex: "manuscript",
  csv: "csv",
  ipynb: "notebook-preview",
  canvas: "map-preview",
  chart: "chart-data",
  figure: "figure-panels",
  crate: "data-package",
  molecule: "molecule",
  image: "image",
  pdf: "pdf",
  media: "media",
  hdf5: "hdf5",
  mesh: "mesh",
  fits: "fits",
  binary: "binary",
};

const VIEWER_FORMATS: ReadonlyMap<string, FormatId> = new Map([
  ...FORMAT_IDS.map((format) => [DEFAULT_VIEWERS[format], format] as const),
]);

/** The format a built-in viewer opens, or `undefined` for a viewer this code does not know (a plugin's). */
export const viewerFormat = (viewer: string): FormatId | undefined => VIEWER_FORMATS.get(viewer);

export type CompiledGlob =
  | { readonly ok: true; test(path: string): boolean }
  | { readonly ok: false; readonly problem: string };

/**
 * A glob of the project. `*` is any run of characters but `/`, `**` any run at all, `?` one character but `/`,
 * `{a,b}` alternatives (not nested). A glob with no `/` matches the file name at any depth; one with a `/`
 * matches the project-relative path. A broken glob is a `problem`, never an exception.
 */
export function compileGlob(glob: string): CompiledGlob {
  const bad = (problem: string): CompiledGlob => ({ ok: false, problem });
  if (glob.trim() === "") return bad("the glob is empty");
  if (glob.includes("\0")) return bad("the glob has a NUL byte");
  if (glob.startsWith("/")) return bad("the glob must be relative to the project");
  if (glob.split("/").includes("..")) return bad("the glob must not contain `..`");
  let source = "";
  let open = false;
  for (let at = 0; at < glob.length; at++) {
    const char = glob.charAt(at);
    if (char === "*") {
      if (glob.charAt(at + 1) === "*") {
        source += ".*";
        at++;
      } else source += "[^/]*";
    } else if (char === "?") source += "[^/]";
    else if (char === "{") {
      if (open) return bad("alternatives {…} cannot be nested");
      open = true;
      source += "(?:";
    } else if (char === "}") {
      if (!open) return bad("a } has no {");
      open = false;
      source += ")";
    } else if (char === "," && open) source += "|";
    else source += char.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
  }
  if (open) return bad("a { is not closed");
  const pattern = new RegExp(`^${source}$`);
  const byName = !glob.includes("/");
  return {
    ok: true,
    test: (path) => pattern.test(byName ? path.slice(path.lastIndexOf("/") + 1) : path),
  };
}

export interface ChosenViewer {
  readonly viewer: string;
  /** What decided it. */
  readonly from: "association" | "location" | "default";
  readonly format: FormatId;
  /** Associations that could not apply, in words (a broken glob, a text viewer on binary bytes). */
  readonly problems: string[];
}

/** The viewer and format of a file: association over the manuscript location over the extension over the sniff. */
export function chooseViewer(input: {
  readonly path: string;
  /** The start of the file, for the sniff. */
  readonly head?: Uint8Array;
  readonly associations: readonly Association[];
  /** The file `locations.manuscript` names, as a project-relative path. */
  readonly manuscriptMain?: string;
}): ChosenViewer {
  const base = formatOf(input.path, input.head);
  const problems: string[] = [];
  let chosen: { viewer: string } | undefined;
  for (const association of input.associations) {
    const glob = compileGlob(association.glob);
    if (!glob.ok) {
      problems.push(`association ${JSON.stringify(association.glob)}: ${glob.problem}`);
      continue;
    }
    if (chosen !== undefined || !glob.test(input.path)) continue;
    const format = viewerFormat(association.viewer) ?? base;
    if (base === "binary" && isTextFormat(format)) {
      problems.push(
        `association ${JSON.stringify(association.glob)}: ${input.path} holds binary bytes, so the ${association.viewer} viewer does not open it`,
      );
      continue;
    }
    chosen = { viewer: association.viewer };
  }
  if (chosen !== undefined)
    return {
      viewer: chosen.viewer,
      from: "association",
      format: viewerFormat(chosen.viewer) ?? base,
      problems,
    };
  if (
    input.manuscriptMain !== undefined &&
    input.manuscriptMain === input.path &&
    base !== "binary"
  )
    return { viewer: "manuscript", from: "location", format: "latex", problems };
  return { viewer: DEFAULT_VIEWERS[base], from: "default", format: base, problems };
}

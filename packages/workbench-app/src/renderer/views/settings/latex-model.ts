import type { Methods } from "@kinquiria/workbench-server/protocol";

/** What `manuscript.toolchain` reports: the tools found on this computer's PATH and the route a build takes. */
export type Toolchain = Methods["manuscript.toolchain"]["result"];
export type Engine = "pdflatex" | "xelatex" | "lualatex";

export interface ToolRow {
  /** The name the mockup's table gives the tool. */
  readonly name: string;
  readonly does: string;
  readonly found: boolean;
}
export interface EngineOption {
  readonly value: Engine;
  readonly label: string;
  readonly found: boolean;
}

/** Editor and LaTeX, LaTeX environment section: `none` is settings-latex.html#none, `found` is #found. */
export type LatexPage =
  | { readonly state: "none" }
  | {
      readonly state: "found";
      readonly title: string;
      readonly environment: string;
      /** The folder the route's tool is in. */
      readonly foundAt: string;
      readonly installedBy: "Your system";
      readonly usedForBuilds: "Yes";
      readonly rows: readonly ToolRow[];
      /** The sentence under the table, from what is missing; absent when nothing is. */
      readonly note?: string;
      readonly engines: readonly EngineOption[];
    };

const ROWS = [
  {
    tool: "latexmk",
    name: "latexmk",
    does: "Runs the engine and the bibliography tool as many times as a build needs",
  },
  { tool: "pdflatex", name: "pdfLaTeX", does: "Engine, the usual one" },
  { tool: "xelatex", name: "XeLaTeX", does: "Engine for Unicode text and system fonts" },
  {
    tool: "lualatex",
    name: "LuaLaTeX",
    does: "Engine for Unicode text, system fonts and Lua code",
  },
  { tool: "bibtex", name: "BibTeX", does: "Bibliography tool" },
  { tool: "biber", name: "Biber", does: "Bibliography tool for biblatex" },
] as const;

const ENGINES: readonly { value: Engine; label: string }[] = [
  { value: "pdflatex", label: "pdfLaTeX" },
  { value: "xelatex", label: "XeLaTeX" },
  { value: "lualatex", label: "LuaLaTeX" },
];

/** The environment as the tools state it; a distribution no tool stated is not guessed. */
function environmentOf(distribution: Toolchain["distribution"]): string {
  if (distribution === undefined) return "LaTeX";
  return distribution.name === "TeX Live" && distribution.year !== undefined
    ? `TeX Live ${distribution.year}`
    : distribution.name;
}

const dirOf = (path: string): string => {
  const cut = path.lastIndexOf("/");
  return cut <= 0 ? (cut === 0 ? "/" : ".") : path.slice(0, cut);
};

export function latexPageOf(report: Toolchain): LatexPage {
  if (report.route === undefined) return { state: "none" };
  const names = new Set(
    [...report.engines, ...report.drivers, ...report.bibliography].map(
      (tool) => tool.name as string,
    ),
  );
  const environment = environmentOf(report.distribution);
  const sentences: string[] = [];
  // Tectonic runs the whole build and fetches what it needs itself: latexmk and BibTeX are not what is missing then.
  if (report.route.tool !== "tectonic") {
    if (!names.has("latexmk"))
      sentences.push(
        `latexmk was not found, so a build runs the engine ${names.has("bibtex") ? "and BibTeX " : ""}itself, in turn.`,
      );
    if (!names.has("bibtex"))
      sentences.push(
        "BibTeX was not found: a document with a BibTeX bibliography cannot be built until BibTeX is installed.",
      );
  }
  if (!names.has("biber"))
    sentences.push(
      "Biber was not found: a document that uses biblatex with Biber cannot be built until Biber is installed.",
    );
  return {
    state: "found",
    title: `${environment} found`,
    environment,
    foundAt: dirOf(report.route.path),
    installedBy: "Your system",
    usedForBuilds: "Yes",
    rows: ROWS.map((row) => ({ name: row.name, does: row.does, found: names.has(row.tool) })),
    ...(sentences.length === 0 ? {} : { note: sentences.join(" ") }),
    engines: ENGINES.map((engine) => ({ ...engine, found: names.has(engine.value) })),
  };
}

/** What Look again says once it has looked (the mockup's `#lx-look` line). */
export function lookedAgain(before: LatexPage | undefined, after: LatexPage): string {
  if (after.state === "none") return "Looked again: no LaTeX environment found.";
  const same =
    before?.state === "found" &&
    before.environment === after.environment &&
    before.foundAt === after.foundAt;
  return `Looked again: ${after.environment} at ${after.foundAt} ${same ? "is still" : "is now"} the environment in use.`;
}

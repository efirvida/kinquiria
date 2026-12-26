import type { Methods } from "@kinquiria/workbench-server/protocol";

/** What `manuscript.toolchain` reports: the tools found on this computer's PATH and the route a build takes. */
export type Toolchain = Methods["manuscript.toolchain"]["result"];
export type Engine = "pdflatex" | "xelatex" | "lualatex";

export const ENGINES: readonly { readonly value: Engine; readonly label: string }[] = [
  { value: "pdflatex", label: "pdfLaTeX" },
  { value: "xelatex", label: "XeLaTeX" },
  { value: "lualatex", label: "LuaLaTeX" },
];

/** A LaTeX of the person's own, as its tools state it; a distribution no tool stated is not guessed. */
export interface OwnLatex {
  /** "TeX Live 2025"; absent when no tool said which it is. */
  readonly name?: string;
  /** The folder of the program that builds. */
  readonly at: string;
  readonly has: ReadonlySet<string>;
  /** Tectonic of the person's own: it runs the whole build and has no other engines. */
  readonly whole: boolean;
}

const folderOf = (path: string): string => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut === 0 ? "/" : cut < 0 ? "." : path.slice(0, cut);
};

/** The LaTeX of the person's own, in use or not. */
export function ownLatexOf(report: Toolchain): OwnLatex | undefined {
  const tools = [...report.engines, ...report.drivers];
  const managed = report.managed?.inUse === true;
  // The one that builds; when Tectonic builds instead of it, the first there is.
  const first = managed ? tools[0] : report.route;
  if (first === undefined) return undefined;
  const distribution = managed ? report.own : report.distribution;
  const name = [distribution?.name, distribution?.year].filter(Boolean).join(" ");
  return {
    ...(name === "" ? {} : { name }),
    at: folderOf(first.path),
    has: new Set([...tools, ...report.bibliography].map((tool) => tool.name)),
    whole: tools.every((tool) => tool.name === "tectonic"),
  };
}

/** What a build uses: the person's own LaTeX, the application's Tectonic, or nothing. */
export function latexOf(
  report: Toolchain,
):
  | { readonly state: "none" }
  | { readonly state: "managed"; readonly cacheBytes: number }
  | ({ readonly state: "found" } & OwnLatex) {
  if (report.managed?.inUse === true)
    return { state: "managed", cacheBytes: report.managed.cacheBytes ?? 0 };
  const own = ownLatexOf(report);
  return own === undefined ? { state: "none" } : { state: "found", ...own };
}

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

/** What a build uses: the person's own LaTeX wins, then the application's Tectonic, then nothing. */
export function latexOf(
  report: Toolchain,
):
  | { readonly state: "none" }
  | { readonly state: "managed"; readonly cacheBytes: number }
  | ({ readonly state: "found" } & OwnLatex) {
  if (report.managed?.inUse === true)
    return { state: "managed", cacheBytes: report.managed.cacheBytes ?? 0 };
  if (report.route === undefined) return { state: "none" };
  const { distribution, route } = report;
  const name = [distribution?.name, distribution?.year].filter(Boolean).join(" ");
  return {
    state: "found",
    ...(name === "" ? {} : { name }),
    at: folderOf(route.path),
    has: new Set(
      [...report.engines, ...report.drivers, ...report.bibliography].map((tool) => tool.name),
    ),
    whole: route.tool === "tectonic",
  };
}

/**
 * The commands and environments that people copy from one document to another, and the packages that have them: the first is
 * the one to load. Only those that LaTeX itself does not have, and that a document cannot use without one of them.
 */
const OF: readonly (readonly [readonly string[], readonly string[], (readonly string[])?])[] = [
  [["booktabs"], ["toprule", "midrule", "bottomrule", "cmidrule", "addlinespace"]],
  [
    ["graphicx", "graphics"],
    ["includegraphics", "rotatebox", "resizebox", "scalebox"],
  ],
  [
    ["amsmath"],
    ["dfrac", "tfrac", "eqref", "operatorname", "DeclareMathOperator", "intertext", "dbinom"],
    [
      "align",
      "align*",
      "gather",
      "gather*",
      "multline",
      "multline*",
      "pmatrix",
      "bmatrix",
      "vmatrix",
      "cases",
      "aligned",
      "split",
    ],
  ],
  [
    ["amssymb", "amsfonts"],
    ["mathbb", "mathfrak", "lesssim", "gtrsim", "checkmark"],
  ],
  [["amsthm", "ntheorem"], ["theoremstyle", "newtheoremstyle"], ["proof"]],
  [["bm"], ["bm"]],
  [["mathtools"], ["coloneqq", "DeclarePairedDelimiter", "prescript"], ["dcases"]],
  [["cancel"], ["cancel", "bcancel", "xcancel"]],
  [["nicefrac", "units"], ["nicefrac"]],
  [
    ["xcolor", "color"],
    ["textcolor", "definecolor", "colorbox", "fcolorbox", "pagecolor"],
  ],
  [["xcolor"], ["colorlet"]],
  [
    ["colortbl", "xcolor"],
    ["cellcolor", "rowcolor", "columncolor"],
  ],
  [["hyperref"], ["href", "autoref", "hypersetup", "texorpdfstring", "nolinkurl"]],
  [["url", "hyperref"], ["url"]],
  [["cleveref"], ["cref", "Cref", "crefname"]],
  [
    ["natbib", "biblatex"],
    ["citep", "citet", "citealp", "citealt"],
  ],
  [["biblatex"], ["parencite", "textcite", "autocite", "printbibliography", "addbibresource"]],
  [["siunitx"], ["SI", "si", "qty", "unit", "sisetup", "DeclareSIUnit"]],
  [["multirow"], ["multirow"]],
  [["makecell"], ["makecell", "thead"]],
  [["subcaption"], ["subcaptionbox"], ["subfigure", "subtable"]],
  [["subfig", "subfigure"], ["subfloat"]],
  [["caption"], ["captionsetup", "captionof"]],
  [["tabularx"], [], ["tabularx"]],
  [["longtable"], [], ["longtable"]],
  [["threeparttable"], [], ["threeparttable", "tablenotes"]],
  [["adjustbox"], ["adjustbox"], ["adjustbox"]],
  [["wrapfig"], [], ["wrapfigure", "wraptable"]],
  [["rotating"], [], ["sidewaysfigure", "sidewaystable"]],
  [["pdflscape", "lscape"], [], ["landscape"]],
  [["float"], ["newfloat", "floatstyle", "restylefloat"]],
  [["listings"], ["lstset", "lstinline", "lstinputlisting", "lstdefinestyle"], ["lstlisting"]],
  [["minted"], ["mintinline", "inputminted", "setminted"], ["minted"]],
  [["algorithm", "algorithm2e"], [], ["algorithm"]],
  [["algpseudocode", "algorithmic", "algorithmicx"], [], ["algorithmic"]],
  [["tikz"], ["tikz", "usetikzlibrary", "tikzset", "tikzstyle"], ["tikzpicture"]],
  [["tikz-cd"], [], ["tikzcd"]],
  [["pgfplots"], ["pgfplotsset", "addplot"]],
  [["tcolorbox"], ["tcbset", "newtcolorbox"], ["tcolorbox"]],
  [["enumitem"], ["setlist", "newlist"]],
  [["mhchem"], ["ce"]],
  [["chemfig"], ["chemfig"]],
  [["csquotes"], ["enquote", "textquote", "blockquote"]],
  [["glossaries"], ["newacronym", "newglossaryentry", "printglossary", "makeglossaries"]],
  [["todonotes"], ["todo", "listoftodos", "missingfigure"]],
  [["pdfpages"], ["includepdf"]],
  [["ulem"], ["sout", "uline", "uwave"]],
  [["fancyhdr"], ["fancyhf", "fancyhead", "fancyfoot", "fancypagestyle"]],
  [["geometry"], ["geometry", "newgeometry"]],
  [["setspace"], ["doublespacing", "onehalfspacing", "singlespacing", "setstretch"]],
  [["lipsum"], ["lipsum"]],
  [["blindtext"], ["blindtext", "Blindtext"]],
  [["comment", "verbatim"], [], ["comment"]],
  [["appendix"], [], ["appendices"]],
  [["multicol"], [], ["multicols", "multicols*"]],
  [["svg"], ["includesvg"]],
  [["fontspec"], ["setmainfont", "setsansfont", "setmonofont"]],
];

export interface OfPackage {
  /** `\toprule`, or `tabularx` for an environment. */
  readonly name: string;
  readonly packages: readonly string[];
}

const COMMANDS = new Map(
  OF.flatMap(([packages, commands]) => commands.map((name) => [name, packages] as const)),
);
const ENVIRONMENTS = new Map(
  OF.flatMap(([packages, , environments = []]) =>
    environments.map((name) => [name, packages] as const),
  ),
);

/** The commands and environments of packages that a text uses, each once, with where the first is. The text has no comments. */
export function usedOf(text: string): (OfPackage & { readonly at: number })[] {
  const found = new Map<string, OfPackage & { at: number }>();
  for (const match of text.matchAll(/\\begin\s*\{([A-Za-z]+\*?)\}|\\([A-Za-z]+)/g)) {
    const [, environment, command] = match;
    const name = command === undefined ? (environment ?? "") : `\\${command}`;
    const packages =
      command === undefined ? ENVIRONMENTS.get(environment ?? "") : COMMANDS.get(command);
    if (packages !== undefined && !found.has(name))
      found.set(name, { name, packages, at: match.index });
  }
  return [...found.values()];
}

/** The names above that a package, a class or a preamble defines, or at least names: what it has is not lacking. */
export function namedIn(source: string): Set<string> {
  const named = new Set<string>();
  for (const [, command = "", braced = ""] of source.matchAll(
    /\\([A-Za-z]+)|\{([A-Za-z]+\*?)\}/g,
  )) {
    if (COMMANDS.has(command)) named.add(`\\${command}`);
    // An environment is also the command of its name.
    const environment = command === "" ? braced : command;
    if (ENVIRONMENTS.has(environment)) named.add(environment);
  }
  return named;
}

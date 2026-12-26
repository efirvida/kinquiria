/**
 * The text a new manuscript begins with. Only what every LaTeX has is asked for, so it builds as it is; the line that
 * brings the references in is written when the first one is inserted. What is written is the person's to change.
 */
export type ManuscriptTemplate = "article" | "report" | "thesis";

/** What the field proposes: the name most LaTeX projects give their main file. */
export const MANUSCRIPT_NAME = "main.tex";

const ARTICLE_PARTS = ["Introduction", "Methods", "Results", "Discussion", "Conclusions"];
const REPORT_PARTS = ["Summary", "Purpose", "What was done", "Results", "Recommendations"];
const THESIS_PARTS = [
  "Introduction",
  "State of the art",
  "Methods",
  "Results",
  "Discussion",
  "Conclusions",
];

const document = (
  head: readonly string[],
  front: readonly string[],
  part: "section" | "chapter",
  parts: readonly string[],
): string =>
  `${[
    ...head,
    "\\usepackage{amsmath}",
    "\\usepackage{graphicx}",
    "",
    "\\title{Title}",
    "\\author{Author}",
    "\\date{\\today}",
    "",
    "\\begin{document}",
    "\\maketitle",
    "",
    ...front,
    ...parts.flatMap((name) => [`\\${part}{${name}}`, ""]),
    "\\end{document}",
  ].join("\n")}\n`;

const ABSTRACT = ["\\begin{abstract}", "", "\\end{abstract}", ""];

export function manuscriptText(template: ManuscriptTemplate): string {
  switch (template) {
    case "article":
      return document(["\\documentclass{article}"], ABSTRACT, "section", ARTICLE_PARTS);
    case "report":
      return document(
        ["\\documentclass{article}"],
        ["\\tableofcontents", ""],
        "section",
        REPORT_PARTS,
      );
    case "thesis":
      return document(
        ["\\documentclass[12pt,oneside]{report}"],
        [...ABSTRACT, "\\tableofcontents", ""],
        "chapter",
        THESIS_PARTS,
      );
  }
}

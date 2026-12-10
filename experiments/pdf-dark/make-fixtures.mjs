// Makes the fixtures of experiments/pdf-dark/fixtures with pdflatex (+ python for the photograph and the plots).
// Usage: node make-fixtures.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, copyFileSync, rmSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fx = join(here, "fixtures");
mkdirSync(fx, { recursive: true });
execFileSync("python3", ["-I", join(here, "make-assets.py"), fx], { stdio: "inherit" });

const small = (body, extra = "") => String.raw`\documentclass{article}
\usepackage[paperwidth=9cm,paperheight=5.5cm,margin=4mm]{geometry}
\usepackage{xcolor,graphicx,amsmath,booktabs,colortbl,tikz}
${extra}
\pagestyle{empty}\setlength{\parindent}{0pt}
\begin{document}
${body}
\end{document}`;

const sheets = {
  text: small(String.raw`The quick brown fox jumps over the lazy dog. Black body text in Computer Modern, ten point, set by pdflatex, wrapped over a few lines so that glyph edges are anti-aliased as in a real paper.`),
  "coloured-text": small(String.raw`\textcolor{red}{red text} \textcolor{green!50!black}{dark green} \textcolor{blue}{blue} \textcolor{orange}{orange} \textcolor{violet}{violet} \textcolor{red!60!black}{dark red} \textcolor{gray}{gray text} \textcolor{yellow}{yellow text}`),
  links: small(String.raw`See \href{https://example.org}{a coloured link} and \url{https://example.org/plain}, section~\ref{s}.\section*{x}\label{s}`, String.raw`\usepackage[colorlinks=true,linkcolor=blue,urlcolor=red]{hyperref}`),
  "links-boxed": small(String.raw`See \href{https://example.org}{a boxed link} and \url{https://example.org/plain}.`, String.raw`\usepackage[colorlinks=false,pdfborder={0 0 1}]{hyperref}`),
  table: small(String.raw`\begin{tabular}{|l|r|r|}\hline Item & Value & Error\\\hline\hline alpha & 1.25 & 0.02\\ beta & 3.50 & 0.11\\\hline\end{tabular}\quad
\begin{tabular}{lrr}\toprule Run & $n$ & $p$\\\midrule a & 12 & .04\\ b & 40 & .31\\\bottomrule\end{tabular}`),
  math: small(String.raw`\[ \int_{0}^{\infty} e^{-x^{2}}\,dx=\frac{\sqrt{\pi}}{2},\qquad \sum_{k=1}^{n}k=\frac{n(n+1)}{2} \]
\[ \mathbf{A}=\begin{pmatrix}a&b\\c&d\end{pmatrix},\quad \sqrt{x^2+y^2} \]`),
  photo: small(String.raw`\includegraphics[width=\linewidth]{asset-photo.png}`),
  plot: small(String.raw`\includegraphics[height=4.6cm,keepaspectratio]{asset-plot.pdf}`),
  "plot-transparent": small(String.raw`\includegraphics[height=4.6cm,keepaspectratio]{asset-plot-transparent.pdf}`),
  tikz: small(String.raw`\begin{tikzpicture}[x=0.8cm,y=0.8cm]
\draw[->] (0,0)--(8,0) node[right]{$x$}; \draw[->] (0,0)--(0,3.6) node[above]{$y$};
\draw[red,thick] (0,0.2) sin (2,3) cos (4,0.2) sin (6,3) cos (8,0.2);
\draw[blue,thick] (0,3) .. controls (3,-1) and (5,4) .. (8,1);
\draw[green!60!black,thick,dashed] (0,1)--(8,2.5);
\fill[orange] (4,1.6) circle (3pt); \fill[violet!40] (6.2,0.3) rectangle (7.4,1.1);
\node[draw] at (2,3.4) {label};\end{tikzpicture}`),
  "tikz-shading": small(String.raw`\usetikzlibrary{patterns}\begin{tikzpicture}
\shade[left color=red,right color=blue] (0,0) rectangle (3,1.2);
\fill[red,opacity=0.5] (3.2,0) rectangle (4.6,1.2); \fill[blue,opacity=0.5] (3.8,0.4) rectangle (5.2,1.6);
\fill[pattern=north east lines,pattern color=green!50!black] (5.4,0) rectangle (7,1.2);
\shade[ball color=orange] (1,2.3) circle (0.6); \draw[thick] (3,2.3) circle (0.6); \fill[black] (5,2.3) circle (0.3);
\end{tikzpicture}`),
  box: small(String.raw`\colorbox{yellow!30}{\parbox{0.9\linewidth}{Black text on a pale yellow shaded box, as a note or a highlighted definition.}}\\[3mm]
\fcolorbox{blue!60!black}{blue!8}{\parbox{0.9\linewidth}{Framed pale blue box with a dark blue border.}}`),
  "paper": String.raw`\documentclass[10pt]{article}
\usepackage[a5paper,margin=14mm]{geometry}
\usepackage{xcolor,graphicx,amsmath,booktabs,tikz}
\usepackage[colorlinks=true,linkcolor=blue,urlcolor=red,citecolor=green!50!black]{hyperref}
\pagestyle{empty}
\begin{document}
\section*{A page of a paper}
Body text with a \textcolor{red}{coloured phrase}, a \href{https://example.org}{link}, and an equation
\begin{equation} E=mc^{2}+\int_0^1 x^2\,dx. \end{equation}
\begin{center}\begin{tabular}{lrr}\toprule Run & $n$ & $p$\\\midrule a & 12 & .04\\ b & 40 & .31\\\bottomrule\end{tabular}\end{center}
\begin{center}\includegraphics[width=0.6\linewidth]{asset-plot.pdf}\\ Figure 1: included PDF plot.\end{center}
\begin{center}\includegraphics[width=0.45\linewidth]{asset-photo.png}\quad
\begin{tikzpicture}[scale=0.6]\draw[red,thick](0,0)--(2,2);\draw[blue,thick](0,2)--(2,0);\fill[orange](1,1)circle(2pt);\draw(0,0)rectangle(2,2);\end{tikzpicture}\end{center}
\colorbox{yellow!30}{A shaded definition box.}
\end{document}`,
};

// Stand-in for the papers the task asked to time: the repository tracks one PDF only (3 pages, 1.5 kB), so a 24-page
// two-column paper-like document is made here: dense text, inline maths, tables, an included plot, a photograph, TikZ.
{
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const words = "analysis method signal model sample estimate energy dynamics boundary measured reference structure variance response coupling spectrum transport gradient threshold calibration latent cohort effect system parameter observed inference".split(" ");
  const para = (n) => Array.from({ length: n }, (_, i) => (i % 17 === 9 ? `$x_{${i % 5}}=\\alpha^{2}$` : words[Math.floor(rnd() * words.length)])).join(" ") + ".";
  let body = "";
  for (let p = 0; p < 24; p++) {
    body += `\\section{Part ${p + 1}}\n${para(170)}\n\n${para(150)}\n`;
    if (p % 3 === 0) body += String.raw`\begin{equation}\int_0^\infty e^{-t}\,t^{n}\,dt=n!,\qquad \sum_{k}\frac{1}{k^2}\end{equation}\begin{table}[h]\centering\begin{tabular}{lrr}\toprule Run & $n$ & $p$\\\midrule a & 12 & .04\\ b & 40 & .31\\\bottomrule\end{tabular}\end{table}`;
    if (p % 4 === 1) body += String.raw`\begin{figure}[h]\centering\includegraphics[width=0.9\linewidth]{asset-plot.pdf}\caption{Plot.}\end{figure}`;
    if (p % 6 === 2) body += String.raw`\begin{figure}[h]\centering\includegraphics[width=0.7\linewidth]{asset-photo.png}\caption{Photograph.}\end{figure}`;
    if (p % 5 === 3) body += String.raw`\begin{center}\begin{tikzpicture}[scale=0.7]\draw[red,thick](0,0)--(3,2);\draw[blue,thick](0,2)--(3,0);\fill[orange](1.5,1)circle(2pt);\end{tikzpicture}\end{center}`;
    body += "\\clearpage\n";
  }
  sheets.dense = String.raw`\documentclass[10pt,twocolumn]{article}
\usepackage[a4paper,margin=15mm]{geometry}
\usepackage{xcolor,graphicx,amsmath,booktabs,tikz}
\usepackage[colorlinks=true,linkcolor=blue,urlcolor=red]{hyperref}
\begin{document}
` + body + "\\end{document}";
}
const log = [];
for (const [name, src] of Object.entries(sheets)) {
  writeFileSync(join(fx, `${name}.tex`), src);
  execFileSync("pdflatex", ["-interaction=nonstopmode", "-halt-on-error", `${name}.tex`], { cwd: fx, stdio: "ignore" });
  if (name === "links" || name === "links-boxed")
    execFileSync("pdflatex", ["-interaction=nonstopmode", `${name}.tex`], { cwd: fx, stdio: "ignore" });
  log.push(name);
}
for (const f of readdirSync(fx)) if (/\.(aux|log|out)$/.test(f)) rmSync(join(fx, f));
console.log("made:", log.join(", "));

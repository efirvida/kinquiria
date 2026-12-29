import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

/** Something of LaTeX that the list of the editor offers while a command is typed (ADR-0111). */
export interface LatexWord {
  /** What is written: `‹1:words›` is a place to fill in, `‹1›` an empty one and `‹0›` where the caret ends. */
  readonly body: string;
  /** What it is for, in words, for who does not know the command. */
  readonly says: MessageDescriptor;
  /** The package that gives it; its line of the preamble is written the first time. */
  readonly needs?: string;
  /** What a symbol looks like. */
  readonly sign?: string;
}

/** A piece ready to fill in: found by its name and by what it says. */
export interface LatexPiece extends LatexWord {
  readonly name: string;
}

const w = String.raw;

export const PIECES: readonly LatexPiece[] = [
  {
    name: "figure",
    says: msg`Figure with its caption`,
    needs: "graphicx",
    body: w`\begin{figure}[ht]
	\centering
	\includegraphics[width=‹1:0.8›\linewidth]{‹2›}
	\caption{‹3:What the figure shows›}
	\label{fig:‹4:name›}
\end{figure}
‹0›`,
  },
  {
    name: "figures",
    says: msg`Two figures side by side`,
    needs: "subcaption",
    body: w`\begin{figure}[ht]
	\centering
	\begin{subfigure}{0.48\linewidth}
		\includegraphics[width=\linewidth]{‹1›}
		\caption{‹2:First›}
	\end{subfigure}\hfill
	\begin{subfigure}{0.48\linewidth}
		\includegraphics[width=\linewidth]{‹3›}
		\caption{‹4:Second›}
	\end{subfigure}
	\caption{‹5:What the two show›}
	\label{fig:‹6:name›}
\end{figure}
‹0›`,
  },
  {
    name: "table",
    says: msg`Table with its caption`,
    needs: "booktabs",
    body: w`\begin{table}[ht]
	\centering
	\caption{‹1:What the table shows›}
	\label{tab:‹2:name›}
	\begin{tabular}{lcc}
		\toprule
		‹3:Case› & ‹4:First› & ‹5:Second› \\
		\midrule
		‹6:A› & ‹7:1› & ‹8:2› \\
		\bottomrule
	\end{tabular}
\end{table}
‹0›`,
  },
  {
    name: "equation",
    says: msg`Numbered equation`,
    body: w`\begin{equation}
	‹1:y = a x + b›
	\label{eq:‹2:name›}
\end{equation}
‹0›`,
  },
  {
    name: "align",
    says: msg`Several equations, aligned`,
    needs: "amsmath",
    body: w`\begin{align}
	‹1:a› &= ‹2:b + c› \label{eq:‹3:first›} \\
	‹4:d› &= ‹5:e + f› \label{eq:‹6:second›}
\end{align}
‹0›`,
  },
  {
    name: "cases",
    says: msg`Function defined by cases`,
    needs: "amsmath",
    body: w`\begin{equation}
	‹1:f(x)› =
	\begin{cases}
		‹2:0› & \text{if } ‹3:x < 0› \\
		‹4:x› & \text{if } ‹5:x \ge 0›
	\end{cases}
	\label{eq:‹6:name›}
\end{equation}
‹0›`,
  },
  {
    name: "matrix",
    says: msg`Matrix`,
    needs: "amsmath",
    body: w`\begin{pmatrix}
	‹1:a› & ‹2:b› \\
	‹3:c› & ‹4:d›
\end{pmatrix}‹0›`,
  },
  {
    name: "list",
    says: msg`List with points`,
    body: w`\begin{itemize}
	\item ‹1:First›
	\item ‹2:Second›
\end{itemize}
‹0›`,
  },
  {
    name: "numbered",
    says: msg`Numbered list`,
    body: w`\begin{enumerate}
	\item ‹1:First›
	\item ‹2:Second›
\end{enumerate}
‹0›`,
  },
  {
    name: "code",
    says: msg`Code, as it is written`,
    needs: "listings",
    body: w`\begin{lstlisting}[language=‹1:Python›, caption={‹2:What it does›}, label={lst:‹3:name›}]
‹4›
\end{lstlisting}
‹0›`,
  },
  {
    name: "algorithm",
    says: msg`Algorithm, step by step`,
    needs: "algpseudocode",
    body: w`\begin{algorithmic}[1]
	\Require ‹1:what it is given›
	\For{‹2:each step›}
		\State ‹3:what is done›
	\EndFor
	\State \Return ‹4:the result›
\end{algorithmic}
‹0›`,
  },
  {
    name: "theorem",
    says: msg`Theorem and its proof`,
    needs: "amsthm",
    body: w`\begin{theorem}[‹1:Name›]
	\label{thm:‹2:name›}
	‹3:What it states.›
\end{theorem}
\begin{proof}
	‹4›
\end{proof}
‹0›`,
  },
  {
    name: "article",
    says: msg`The start of a whole article`,
    body: w`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{hyperref}

\title{‹1:Title›}
\author{‹2:Your name›}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
	‹3:What was asked, what was done and what was found.›
\end{abstract}

\section{Introduction}
‹0›

\end{document}`,
  },
];

export const COMMANDS: readonly LatexWord[] = [
  { body: w`\section{‹1›}`, says: msg`Section` },
  { body: w`\subsection{‹1›}`, says: msg`Section inside a section` },
  { body: w`\subsubsection{‹1›}`, says: msg`Third level of section` },
  { body: w`\chapter{‹1›}`, says: msg`Chapter, in books and theses` },
  { body: w`\paragraph{‹1›}`, says: msg`Paragraph with a title` },
  { body: w`\textbf{‹1›}`, says: msg`Bold` },
  { body: w`\emph{‹1›}`, says: msg`Emphasis, in italics` },
  { body: w`\textit{‹1›}`, says: msg`Italics` },
  { body: w`\underline{‹1›}`, says: msg`Underlined` },
  { body: w`\texttt{‹1›}`, says: msg`Typewriter letter, for code and file names` },
  { body: w`\textsc{‹1›}`, says: msg`Small capitals` },
  { body: w`\textsuperscript{‹1›}`, says: msg`Raised text` },
  { body: w`\textsubscript{‹1›}`, says: msg`Lowered text` },
  { body: w`\footnote{‹1›}`, says: msg`Note at the foot of the page` },
  { body: w`\label{‹1›}`, says: msg`Name of this place, to refer to it` },
  { body: w`\ref{‹1›}`, says: msg`Number of a figure, table or section` },
  { body: w`\eqref{‹1›}`, says: msg`Number of an equation, in brackets`, needs: "amsmath" },
  { body: w`\pageref{‹1›}`, says: msg`Page where a label is` },
  { body: w`\cref{‹1›}`, says: msg`Reference with its word: “figure 3”`, needs: "cleveref" },
  { body: w`\cite{‹1›}`, says: msg`Citation` },
  { body: w`\citep{‹1›}`, says: msg`Citation in brackets`, needs: "natbib" },
  { body: w`\citet{‹1›}`, says: msg`Citation with the author in the sentence`, needs: "natbib" },
  { body: w`\parencite{‹1›}`, says: msg`Citation in brackets`, needs: "biblatex" },
  {
    body: w`\textcite{‹1›}`,
    says: msg`Citation with the author in the sentence`,
    needs: "biblatex",
  },
  { body: w`\url{‹1›}`, says: msg`Web address`, needs: "hyperref" },
  {
    body: w`\href{‹1:address›}{‹2:words›}`,
    says: msg`Link with words of its own`,
    needs: "hyperref",
  },
  {
    body: w`\includegraphics[width=‹1:0.8›\linewidth]{‹2›}`,
    says: msg`Picture`,
    needs: "graphicx",
  },
  { body: w`\caption{‹1›}`, says: msg`Caption of a figure or a table` },
  { body: w`\centering`, says: msg`Puts what follows in the middle` },
  { body: w`\item ‹0›`, says: msg`Point of a list` },
  { body: w`\input{‹1›}`, says: msg`Puts another file here` },
  { body: w`\include{‹1›}`, says: msg`Puts a chapter here, on a new page` },
  { body: w`\begin{‹1›}`, says: msg`Begins an environment` },
  { body: w`\end{‹1›}`, says: msg`Ends an environment` },
  { body: w`\documentclass{‹1:article›}`, says: msg`Kind of document` },
  { body: w`\usepackage{‹1›}`, says: msg`Adds a package` },
  { body: w`\newcommand{\‹1:name›}[‹2:1›]{‹3›}`, says: msg`A command of your own` },
  { body: w`\title{‹1›}`, says: msg`Title of the document` },
  { body: w`\author{‹1›}`, says: msg`Who signs it` },
  { body: w`\date{‹1:\today›}`, says: msg`Date of the document` },
  { body: w`\maketitle`, says: msg`Writes the title, the authors and the date` },
  { body: w`\tableofcontents`, says: msg`Table of contents` },
  { body: w`\listoffigures`, says: msg`List of figures` },
  { body: w`\listoftables`, says: msg`List of tables` },
  { body: w`\bibliography{‹1:references›}`, says: msg`List of references, with BibTeX` },
  { body: w`\bibliographystyle{‹1:plain›}`, says: msg`Style of the references, with BibTeX` },
  {
    body: w`\addbibresource{‹1:references.bib›}`,
    says: msg`File of the references`,
    needs: "biblatex",
  },
  { body: w`\printbibliography`, says: msg`List of references`, needs: "biblatex" },
  { body: w`\appendix`, says: msg`What follows is an appendix` },
  { body: w`\newpage`, says: msg`New page` },
  { body: w`\clearpage`, says: msg`New page, after the figures that wait` },
  { body: w`\noindent`, says: msg`This paragraph begins with no space` },
  { body: w`\hspace{‹1:1cm›}`, says: msg`Space across` },
  { body: w`\vspace{‹1:1cm›}`, says: msg`Space down` },
  { body: w`\hline`, says: msg`Line across a table` },
  { body: w`\toprule`, says: msg`First line of a table`, needs: "booktabs" },
  { body: w`\midrule`, says: msg`Line under the head of a table`, needs: "booktabs" },
  { body: w`\bottomrule`, says: msg`Last line of a table`, needs: "booktabs" },
  { body: w`\multicolumn{‹1:2›}{‹2:c›}{‹3›}`, says: msg`Cell over several columns` },
  { body: w`\multirow{‹1:2›}{*}{‹2›}`, says: msg`Cell over several rows`, needs: "multirow" },
  { body: w`\qty{‹1:3.5›}{‹2:\mega\pascal›}`, says: msg`Quantity with its unit`, needs: "siunitx" },
  { body: w`\num{‹1:1.2e6›}`, says: msg`Number, written well`, needs: "siunitx" },
  { body: w`\unit{‹1:\metre\per\second›}`, says: msg`Unit`, needs: "siunitx" },
  { body: w`\textcolor{‹1:red›}{‹2›}`, says: msg`Text in colour`, needs: "xcolor" },
  { body: w`\frac{‹1›}{‹2›}`, says: msg`Fraction` },
  { body: w`\sqrt{‹1›}`, says: msg`Square root` },
  { body: w`\sum_{‹1:i=1›}^{‹2:n›}`, says: msg`Sum`, sign: "∑" },
  { body: w`\prod_{‹1:i=1›}^{‹2:n›}`, says: msg`Product`, sign: "∏" },
  { body: w`\int_{‹1:a›}^{‹2:b›}`, says: msg`Integral`, sign: "∫" },
  { body: w`\lim_{‹1:x \to 0›}`, says: msg`Limit` },
  { body: w`\partial`, says: msg`Partial derivative`, sign: "∂" },
  { body: w`\nabla`, says: msg`Gradient`, sign: "∇" },
  { body: w`\infty`, says: msg`Infinity`, sign: "∞" },
  { body: w`\left( ‹1› \right)`, says: msg`Brackets as tall as what they hold` },
  { body: w`\mathbf{‹1›}`, says: msg`Bold in a formula` },
  { body: w`\mathrm{‹1›}`, says: msg`Upright letters in a formula` },
  { body: w`\mathbb{‹1:R›}`, says: msg`Letter of a set of numbers`, needs: "amssymb", sign: "ℝ" },
  { body: w`\mathcal{‹1:L›}`, says: msg`Script letter`, sign: "ℒ" },
  { body: w`\text{‹1›}`, says: msg`Words in a formula`, needs: "amsmath" },
  { body: w`\bar{‹1:x›}`, says: msg`Bar over a letter: a mean`, sign: "x̄" },
  { body: w`\hat{‹1:x›}`, says: msg`Hat over a letter: an estimate`, sign: "x̂" },
  { body: w`\vec{‹1:x›}`, says: msg`Arrow over a letter: a vector`, sign: "x⃗" },
  { body: w`\dot{‹1:x›}`, says: msg`Dot over a letter: a rate`, sign: "ẋ" },
  { body: w`\times`, says: msg`Times`, sign: "×" },
  { body: w`\cdot`, says: msg`Dot of a product`, sign: "·" },
  { body: w`\pm`, says: msg`Plus or minus`, sign: "±" },
  { body: w`\leq`, says: msg`Less than or equal`, sign: "≤" },
  { body: w`\geq`, says: msg`Greater than or equal`, sign: "≥" },
  { body: w`\neq`, says: msg`Not equal`, sign: "≠" },
  { body: w`\approx`, says: msg`About equal`, sign: "≈" },
  { body: w`\sim`, says: msg`Similar, or distributed as`, sign: "∼" },
  { body: w`\propto`, says: msg`Proportional to`, sign: "∝" },
  { body: w`\in`, says: msg`Is in the set`, sign: "∈" },
  { body: w`\subset`, says: msg`Is part of the set`, sign: "⊂" },
  { body: w`\cup`, says: msg`Union`, sign: "∪" },
  { body: w`\cap`, says: msg`Intersection`, sign: "∩" },
  { body: w`\forall`, says: msg`For all`, sign: "∀" },
  { body: w`\exists`, says: msg`There is`, sign: "∃" },
  { body: w`\to`, says: msg`Arrow`, sign: "→" },
  { body: w`\Rightarrow`, says: msg`Implies`, sign: "⇒" },
  { body: w`\ldots`, says: msg`Three dots`, sign: "…" },
  ...(
    [
      ["alpha", "α"],
      ["beta", "β"],
      ["gamma", "γ"],
      ["Gamma", "Γ"],
      ["delta", "δ"],
      ["Delta", "Δ"],
      ["epsilon", "ϵ"],
      ["varepsilon", "ε"],
      ["zeta", "ζ"],
      ["eta", "η"],
      ["theta", "θ"],
      ["Theta", "Θ"],
      ["kappa", "κ"],
      ["lambda", "λ"],
      ["Lambda", "Λ"],
      ["mu", "μ"],
      ["nu", "ν"],
      ["xi", "ξ"],
      ["pi", "π"],
      ["rho", "ρ"],
      ["sigma", "σ"],
      ["Sigma", "Σ"],
      ["tau", "τ"],
      ["phi", "ϕ"],
      ["varphi", "φ"],
      ["Phi", "Φ"],
      ["chi", "χ"],
      ["psi", "ψ"],
      ["Psi", "Ψ"],
      ["omega", "ω"],
      ["Omega", "Ω"],
    ] as const
  ).map(([name, sign]) => ({ body: `\\${name}`, says: msg`Greek letter`, sign })),
];

/** What goes between `\begin{` and its end; the name is written by who offers it. */
export interface LatexName {
  readonly name: string;
  readonly says: MessageDescriptor;
  readonly needs?: string;
  /** What follows the name on its line, and what is inside; one empty line when absent. */
  readonly args?: string;
  readonly inside?: string;
}

export const ENVIRONMENTS: readonly LatexName[] = [
  { name: "abstract", says: msg`Summary of the document` },
  { name: "itemize", says: msg`List with points`, inside: w`\item ‹1›` },
  { name: "enumerate", says: msg`Numbered list`, inside: w`\item ‹1›` },
  {
    name: "description",
    says: msg`List of terms and what they mean`,
    inside: w`\item[‹1:term›] ‹2›`,
  },
  {
    name: "figure",
    says: msg`Figure, placed where it fits`,
    args: "[ht]",
    inside: "\\centering\n\t‹1›",
  },
  {
    name: "figure*",
    says: msg`Figure over the two columns`,
    args: "[t]",
    inside: "\\centering\n\t‹1›",
  },
  {
    name: "subfigure",
    says: msg`One of several figures together`,
    needs: "subcaption",
    args: w`{‹1:0.48›\linewidth}`,
    inside: "‹2›",
  },
  {
    name: "table",
    says: msg`Table, placed where it fits`,
    args: "[ht]",
    inside: "\\centering\n\t‹1›",
  },
  {
    name: "table*",
    says: msg`Table over the two columns`,
    args: "[t]",
    inside: "\\centering\n\t‹1›",
  },
  {
    name: "tabular",
    says: msg`Rows and columns`,
    args: "{‹1:lcc›}",
    inside: w`‹2› & ‹3› & ‹4› \\`,
  },
  {
    name: "longtable",
    says: msg`Table that goes on over several pages`,
    needs: "longtable",
    args: "{‹1:lcc›}",
    inside: w`‹2› & ‹3› & ‹4› \\`,
  },
  { name: "equation", says: msg`Numbered equation` },
  { name: "equation*", says: msg`Equation with no number`, needs: "amsmath" },
  { name: "align", says: msg`Several equations, aligned`, needs: "amsmath", inside: "‹1› &= ‹2›" },
  {
    name: "align*",
    says: msg`Several equations, aligned, with no numbers`,
    needs: "amsmath",
    inside: "‹1› &= ‹2›",
  },
  {
    name: "cases",
    says: msg`Function defined by cases`,
    needs: "amsmath",
    inside: w`‹1› & ‹2› \\`,
  },
  {
    name: "pmatrix",
    says: msg`Matrix in round brackets`,
    needs: "amsmath",
    inside: w`‹1› & ‹2› \\`,
  },
  {
    name: "bmatrix",
    says: msg`Matrix in square brackets`,
    needs: "amsmath",
    inside: w`‹1› & ‹2› \\`,
  },
  { name: "center", says: msg`Text in the middle` },
  { name: "quote", says: msg`Words quoted in their own paragraph` },
  { name: "verbatim", says: msg`Text exactly as it is written` },
  { name: "lstlisting", says: msg`Code, as it is written`, needs: "listings" },
  {
    name: "minipage",
    says: msg`Box as a small page`,
    args: w`{‹1:0.48›\linewidth}`,
    inside: "‹2›",
  },
  { name: "theorem", says: msg`Theorem`, needs: "amsthm" },
  { name: "proof", says: msg`Proof`, needs: "amsthm" },
  { name: "frame", says: msg`Slide, in a presentation`, args: "{‹1:Title›}", inside: "‹2›" },
  { name: "tikzpicture", says: msg`Drawing made with commands`, needs: "tikz" },
  { name: "document", says: msg`The text of the document` },
];

export const PACKAGES: readonly LatexName[] = [
  { name: "amsmath", says: msg`Equations: aligned, by cases, matrices` },
  { name: "amssymb", says: msg`More symbols for formulas` },
  { name: "amsthm", says: msg`Theorems and proofs` },
  { name: "graphicx", says: msg`Pictures` },
  { name: "booktabs", says: msg`Tables with good lines` },
  { name: "hyperref", says: msg`Links in the PDF` },
  { name: "cleveref", says: msg`References with their word: “figure 3”` },
  { name: "siunitx", says: msg`Quantities, numbers and units` },
  { name: "subcaption", says: msg`Several figures together, each with its caption` },
  { name: "caption", says: msg`How captions look` },
  { name: "geometry", says: msg`Size and margins of the page` },
  { name: "babel", says: msg`The language of the document` },
  { name: "inputenc", says: msg`Accents, in old installations` },
  { name: "fontenc", says: msg`Letters with accents in the PDF` },
  { name: "microtype", says: msg`Finer spacing of the text` },
  { name: "natbib", says: msg`Citations by author and year, with BibTeX` },
  { name: "biblatex", says: msg`Citations and references, with Biber` },
  { name: "csquotes", says: msg`Quotation marks of each language` },
  { name: "xcolor", says: msg`Colours` },
  { name: "listings", says: msg`Code, as it is written` },
  { name: "algorithm", says: msg`Algorithms, placed where they fit` },
  { name: "algpseudocode", says: msg`Algorithms, step by step` },
  { name: "multirow", says: msg`Cells over several rows` },
  { name: "longtable", says: msg`Tables over several pages` },
  { name: "tabularx", says: msg`Tables as wide as you say` },
  { name: "enumitem", says: msg`How lists look` },
  { name: "setspace", says: msg`Space between lines` },
  { name: "fancyhdr", says: msg`Head and foot of the pages` },
  { name: "lineno", says: msg`Numbers of the lines, for the reviewers` },
  { name: "tikz", says: msg`Drawings made with commands` },
  { name: "pgfplots", says: msg`Charts made from data` },
  { name: "pdfpages", says: msg`Pages of another PDF` },
  { name: "float", says: msg`Figures exactly where they are written` },
  { name: "placeins", says: msg`Figures that do not leave their section` },
  { name: "todonotes", says: msg`Notes of what is left to do` },
  { name: "mhchem", says: msg`Chemical formulas` },
  { name: "authblk", says: msg`Authors and where they work` },
  { name: "appendix", says: msg`Appendices` },
  { name: "glossaries", says: msg`Acronyms and terms` },
  { name: "bm", says: msg`Bold symbols in formulas` },
];

export const CLASSES: readonly LatexName[] = [
  { name: "article", says: msg`Article` },
  { name: "report", says: msg`Report, with chapters` },
  { name: "book", says: msg`Book` },
  { name: "beamer", says: msg`Slides` },
  { name: "letter", says: msg`Letter` },
  { name: "memoir", says: msg`Book or thesis, with much to choose` },
  { name: "scrartcl", says: msg`Article, in the European manner` },
  { name: "elsarticle", says: msg`Article for Elsevier` },
  { name: "IEEEtran", says: msg`Article for IEEE` },
  { name: "revtex4-2", says: msg`Article for APS and AIP` },
  { name: "acmart", says: msg`Article for ACM` },
  { name: "sn-jnl", says: msg`Article for Springer Nature` },
];

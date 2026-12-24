<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/design/mockups/assets/kinquiria-horizontal-dark.png">
  <img alt="Kinquiria" src="docs/design/mockups/assets/kinquiria-horizontal-light.png" width="380">
</picture>

### From the first search to the finished paper, without losing where anything came from.

A free, open-source desktop workplace for scientific research.<br>
Your literature, notes, data, claims and manuscript in one place, joined to each other.

[**Get started**](docs/getting-started.md) · [What it does](#one-place-for-the-whole-investigation) · [Where it stands today](#where-it-stands-today) · [Take part](CONTRIBUTING.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e)](LICENSE)
[![Status: early version](https://img.shields.io/badge/status-early%20version-b45309)](#where-it-stands-today)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/claims-dark.webp">
  <img alt="The claims of an investigation, each with the evidence for and against it and what has been checked" src="docs/images/claims-light.webp">
</picture>

## You know the feeling

A reviewer asks where a number came from, and it takes you an afternoon to find out. You remember reading the perfect sentence, but not in which of two hundred PDFs. A figure in the paper is not the one the last version of the script makes, and nobody notices until it is printed.

Research is spread over a reference manager, a folder of PDFs, a notebook, a text editor and a chat window, and none of them knows about the others. **Kinquiria keeps the thread between them.** A sentence in your paper leads to the claim it states, the claim to its evidence, and the evidence to the exact words on the page.

## One place for the whole investigation

### Find what has been published

Ask a question in your own words, start from a paper you like, or write the full boolean query yourself. Kinquiria searches OpenAlex, Crossref, arXiv, Semantic Scholar and PubMed at once, and Scopus if you have a key, joins the duplicates and tells you which source did not answer. You decide what is relevant, and every search is kept so that you can report it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/discover-dark.webp">
  <img alt="The works found for a research question, with what is relevant and why" src="docs/images/discover-light.webp">
</picture>

### Read, and keep what matters

Bring your `.bib` file or your folder of PDFs. Highlight, write notes on a passage, a figure or an equation, and find any of them later. A printed equation becomes LaTeX and a printed table becomes a CSV.

### Get the numbers behind a chart

The authors published the plot and not the data? Take the points from the figure, by hand or found for you, on linear or logarithmic axes. You get a CSV with the uncertainty of each value, and it always says that it was read from a figure.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chart-data-dark.webp">
  <img alt="A chart from a paper and the values read from it, with their uncertainty" src="docs/images/chart-data-light.webp">
</picture>

### Think on a map

Put hypotheses, notes, sources, claims and figures on a map and draw how they relate. Your notes also show how they are connected by themselves.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp">
  <img alt="A map that joins a question with hypotheses, a claim and its evidence" src="docs/images/map-light.webp">
</picture>

### Analyse your data

Real Jupyter notebooks and plain scripts, with the variables and plots beside them and an environment for each project. Keep a figure or a table, and it remembers the notebook and the cell that made it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/notebook-dark.webp">
  <img alt="A notebook with a fatigue curve fitted to test data and its variables beside it" src="docs/images/notebook-light.webp">
</picture>

### Write the paper

A LaTeX editor with the PDF beside it. Look for a citation or a figure and see it before you insert it. Comments and suggested changes work as you expect, and before you send the paper a check goes through its numbers, references, figures and the rules of the journal.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/manuscript-review-dark.webp">
  <img alt="A manuscript with comments of coauthors and a change suggested by the agent" src="docs/images/manuscript-review-light.webp">
</picture>

## An assistant that shows its work

Kinquiria has an AI agent, and you choose the model behind it. It can search, read, analyse and suggest text. What it cannot do is decide for you:

- **It suggests, you accept.** A change to your text or a new claim waits for your answer.
- **It points to the passage** its answer comes from, so you can read it yourself.
- **"I found no evidence" is an answer.** It is not replaced by a guess.
- **Important results can go before a panel** of several AI reviewers that do not see each other's opinion. You get their disagreements, and not a verdict.

And it is optional: without any AI you can still search, read, take notes, analyse, make claims and write.

## Honest by design

No green tick here says that something is "true". Kinquiria tells you what was checked and what was not: whether the passage is where it is said to be, whether somebody judged that it supports the claim, whether the result was repeated and whether the method was reviewed. The evidence against a claim is shown next to the evidence for it. If a source is retracted, you see which claims rested on it.

## Your research is yours

- Your work is a **folder on your computer**, in files you can open without Kinquiria: PDF, LaTeX, notebooks, CSV, Markdown and JSON.
- **No account and no Kinquiria server.** Searches go to the literature sources you choose. If you use the agent, what it works with goes to the model you connected.
- **Free, with an [MIT licence](LICENSE).** Everything can be inspected and changed.
- In **English and Spanish**, in light and dark.

## Where it stands today

Kinquiria is young, and you should know it before you trust it with your thesis:

- It works on **Linux, started from its source code**. There is no installer to download yet, and it has not been tried on Windows or macOS.
- It has a large set of automatic tests, but **few people have used it for a real investigation**. Keep a copy of your work.
- On its way: your own results as evidence of a claim, more kinds of charts, installers, and working together with the AI assistant you already use. An idea under study is checking derivations with [Lean](https://lean-lang.org/).

If you can live with that, [**get started**](docs/getting-started.md).

## Help to shape it

You do not need to write code. The most useful thing you can tell us is how you work: what you do by hand every week, what a reviewer always asks you, what your field does differently. [Tell us in an issue](https://github.com/efirvida/kinquiria/issues/new/choose), or see [how to take part](CONTRIBUTING.md).

If it is useful in your work, please [cite it](CITATION.cff). If you like where it is going, a star helps other researchers find it.

---

<sub>The screenshots show the application with example data: the people, papers and results in them are invented. Developers: [how it is built](docs/developers.md) and [why](docs/decisions/README.md).</sub>

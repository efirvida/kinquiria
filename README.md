<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/design/mockups/assets/kinquiria-horizontal-dark.png">
  <img alt="Kinquiria" src="docs/design/mockups/assets/kinquiria-horizontal-light.png" width="380">
</picture>

A desktop workbench for scientific research.<br>
Literature, notes, data, claims and the manuscript in one place, joined to each other.

[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/claims-dark.webp">
  <img alt="The claims of an investigation, each with the evidence for and against it and what has been checked" src="docs/images/claims-light.webp">
</picture>

## What it is

Kinquiria is a free, open-source desktop application (Electron and React) for a researcher who wants to
know where every statement of a paper comes from. A sentence of the manuscript leads to the claim it states,
the claim to its evidence, and the evidence to the exact passage of a source or the exact result of an
analysis.

Your work is a folder on your computer, in files you can open without Kinquiria: PDF, LaTeX, Jupyter
notebooks, CSV, Markdown and JSON. There is no account and no Kinquiria server.

## What it does

- **Library.** References from BibTeX, RIS, CSL-JSON or a folder of PDFs, with duplicates detected, full
  texts attached, keywords and themes, and bibliometrics of what you hold.
- **Search of the literature.** One query to OpenAlex, Crossref, arXiv, Semantic Scholar and PubMed (and
  IEEE Xplore, Scopus and Web of Science with your key). Every search is kept. Systematic reviews with a
  protocol, screening and a flow diagram.
- **PDF reader.** Highlights and notes on a passage, a figure, a table or an equation. A printed table
  becomes a CSV and a printed equation becomes LaTeX.
- **Data from a chart.** The points of a published figure as a CSV, with the uncertainty of each value.
- **Notes and maps.** Markdown notes that point to what they are about, and maps (JSON Canvas) that join
  questions, notes, sources and claims.
- **Analysis.** Jupyter notebooks and plain scripts, run in a Python environment that the application makes
  for the project with [pixi](https://pixi.sh). A kept figure or table remembers the cell that made it.
- **Claims.** A ledger of claims, each with the evidence for and against it and the checks that were run.
  It never says "verified": it says what was checked and what was not.
- **Manuscript.** A LaTeX editor with the PDF beside it, SyncTeX in both directions, citations and values
  taken from the library and the ledger, comments and suggested changes, and checks before submission.
- **An optional AI agent.** You choose the model. It can search, read, analyse and suggest text. It only
  proposes: a change to your work waits for your answer. Without it, everything above still works.

The interface is in English and Spanish, with light and dark themes.

## Status

Kinquiria is a pre-release. Know this before you trust it with your thesis:

- It is made and tested on **Linux**. Each version is an AppImage that GitHub builds from its tag and starts on a
  clean system before it is published ([releases](https://github.com/efirvida/kinquiria/releases),
  `.github/workflows/release.yml`). The packages for Windows and macOS are built from the same tag, but they are not
  signed and nobody has used them for real work; commands the agent asks for run isolated on Linux only, so
  elsewhere they are refused.
- It has a large automatic test suite, but few people have used it for a real investigation. Keep a copy of
  your work.
- Programming interfaces and file layouts may still change.

## Run it from source

You need [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 22.19 or newer and
[pnpm](https://pnpm.io/installation) 11.

```sh
git clone https://github.com/efirvida/kinquiria.git
cd kinquiria
pnpm install
pnpm ui                      # builds the application and opens it on its Welcome screen
pnpm ui path/to/project      # opens that project folder
```

The first start takes longer: it builds everything and downloads the Electron binary once.

Optional, and offered from inside the application when needed:

- **Python environments** use pixi. Settings can download it.
- **Building a PDF** needs LaTeX (`latexmk`, Tectonic or a plain engine). Settings › LaTeX offers to get a
  small one if none is found.
- **The agent** needs a model provider, connected in Settings with your own account or key. What the agent
  works with is sent to that provider.

### First steps

1. Choose **New project** and a folder. The folder is your investigation; Kinquiria keeps its own records
   in a hidden folder inside it, `.kinquiria`.
2. In **Library**, import a `.bib` file or a folder of PDFs, or search the literature.
3. Open a PDF and select some text to highlight it or write a note on it.
4. Go on as you like: **Notes** for ideas and maps, **Analysis** for notebooks and scripts, **Claims** for
   results and what they rest on, **Files** for the manuscript.

## Documentation

| If you want to | Read |
| --- | --- |
| Understand how it is built | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Set up, build, test and send a change | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Do a common change step by step | [docs/guides/](docs/README.md#guides) |
| Look something up (packages, files on disk, protocol, variables, words) | [docs/reference/](docs/README.md#reference) |
| Know why a choice was made | [docs/decisions/](docs/decisions/README.md) |

## Take part

You do not need to write code. Telling us how you work, where you got lost, or where the application said
something that was not true is as useful as a patch.
[Open an issue](https://github.com/efirvida/kinquiria/issues/new/choose), or read
[CONTRIBUTING.md](CONTRIBUTING.md). Issues are public: do not include unpublished data or text.

Security problems are reported privately; see [SECURITY.md](SECURITY.md).

The people who have helped are named in [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Licence and citation

Kinquiria is released under the [MIT licence](LICENSE).

If it is useful in your work, please cite it. The citation data is in [CITATION.cff](CITATION.cff), which
GitHub shows as "Cite this repository".

---

<sub>The screenshot shows the application with example data: the people, papers and results in it are invented.</sub>

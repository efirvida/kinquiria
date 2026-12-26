# @kinquiria/formats

Knowledge about file formats, as pure functions: no file system, no network, no dependencies. The server and
the renderer both import it, so they agree on what a file is.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/formats.ts` | The format ids (`csv`, `latex`, `pdf`, `hdf5`, ...), the extension table, and `formatOf(path, head)`, which sniffs the first bytes. |
| `src/associations.ts` | Which viewer opens which format by default, and the project's overrides. |
| `src/encoding.ts` | Detecting and decoding text encodings. |
| `src/csv.ts`, `src/csv-document.ts` | Reading and editing delimited text without losing its dialect. |
| `src/latex-*.ts` | LaTeX: outline, labels, bibliography, macros, a tolerant reader, and the checks that an automatic edit kept the document intact. |
| `src/chart-*.ts` | The chart-data file, and reading values from the drawing of a chart (axes, ticks, traces). |
| `src/figure-*.ts` | The file of a figure of several panels, where each panel goes, and what can be measured of it. |
| `src/pdf-math.ts`, `src/pdf-equations.ts`, `src/pdf-matrix.ts`, `src/pdf-table.ts` | Turning the objects of a PDF page into an equation in LaTeX or a table. |
| `src/text-anchor.ts`, `src/text-changes.ts` | Anchoring a passage in a text that changes; describing the difference between two texts. |
| `src/search.ts` | Search in text with the options of an editor (case, whole word, regular expression). |

## Entry point

`@kinquiria/formats` (`src/index.ts`).

## Tests

```sh
pnpm --filter @kinquiria/formats test
```

## Read next

- [Adding a file format](../../docs/guides/adding-a-file-format.md)
- [Adding a view or a viewer](../../docs/guides/adding-a-view-or-viewer.md)

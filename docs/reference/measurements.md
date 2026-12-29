# Measurements

What was measured, with what, and how to repeat it. A number that cannot be repeated is not here.

## The search in the sources

Made on 2026-12-29 with [LitQA2](https://huggingface.co/datasets/futurehouse/lab-bench) (CC BY-SA 4.0): questions that only one article answers, asked as they are written to the search the agent uses. No model writes or judges anything. Why it is done this way: [ADR-0104](../decisions/0104-the-search-is-measured-with-public-questions.md).

The library has the 91 articles of those questions that PubMed Central gives away with their PDF: 10,556 passages, 93 questions. In 85 of them the sentence that answers was found in one passage of the text read from the PDF; in the other eight it is cut between two passages, is written in other words or is in a figure.

| | First | In the first 5 | In the answer (15 passages) |
| --- | --- | --- | --- |
| The right article, by words | 92 of 93 | 93 of 93 | 93 of 93 |
| The right article, by words and meaning | 91 of 93 | 93 of 93 | 93 of 93 |
| The very sentence, by words | 26 of 85 | 57 of 85 | 66 of 85 |
| The very sentence, by words and meaning | 36 of 85 | 67 of 85 | 76 of 85 |

By words a question took 72 ms; by words and meaning, 400 ms. Preparing the meaning of the whole library took a little over three hours, once.

An article often says the same in several places, so a question whose sentence was not found may still have its answer in another passage. That is not counted here.

These numbers are of a small library, mostly of biology and in English. To repeat them, from `packages/workbench-server` after `pnpm build`:

```sh
node scripts/measure-search.mjs fetch <folder>     # the questions and the articles, about 600 MB
node scripts/measure-search.mjs library <folder>
node scripts/measure-search.mjs score <folder>
```

By words and by meaning together, with the model in the folder that `KINQUIRIA_EMBEDDINGS_DIR` names, `node scripts/measure-search.mjs vectors <folder>` goes before `score`.

## The window: Electron and WebKitGTK

Measured on 2026-12-28 for [ADR-0105](../decisions/0105-the-window-stays-in-electron.md): the same build of the interface, with the example study, served by the same server to Electron 45 and to a bare window of WebKitGTK 2.54 (the engine Tauri uses on Linux). Three runs each, on a computer busy with other work; the lowest and the highest.

| | Electron | WebKitGTK |
|---|---|---|
| The page is ready | 0.6 to 1.3 s | 0.9 to 1.8 s |
| The manuscript opens, with its editor | 1.0 to 1.3 s | 1.6 to 2.9 s |
| The map opens | 0.18 to 0.22 s | 0.28 to 0.44 s |
| The notebook opens | 0.25 to 0.41 s | 0.35 to 0.89 s |
| The ledger opens | 0.53 to 0.66 s | 0.52 to 0.56 s |
| Longest frame while the editor scrolls | 18 to 20 ms | 49 to 82 ms |
| Memory of the window's processes | 432 to 459 MB | 368 to 394 MB, and the container |

The second memory leaves out the test's own container (87 MB of Python); Tauri's would have to be added. The whole application, with its server, used about 560 MB after visiting five views.

To repeat it on Linux, from `packages/workbench-app` after `pnpm build`:

```sh
node scripts/window-engines/serve.mjs                                    # prints the address, and goes on serving it
python3 scripts/window-engines/webkit.py "<address>"                     # needs WebKitGTK 4.1 and PyGObject
node_modules/.bin/electron scripts/window-engines/electron.cjs "<address>"
```

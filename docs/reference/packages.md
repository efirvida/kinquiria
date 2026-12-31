# Packages

The workspace (`pnpm-workspace.yaml`) holds twelve packages under `packages/` and the UI test package
`tests/ui`. Every package is named `@kinquiria/<folder>`, is an ES module written in TypeScript, and is
private (nothing is published to npm).

"Depends on" lists only packages of this workspace, as declared in each `package.json`. The diagram is in
[ARCHITECTURE.md](../../ARCHITECTURE.md#the-packages).

| Package | Purpose | Depends on | Entry | Tests |
| --- | --- | --- | --- | --- |
| `core` | Contracts shared by all: entity kinds, event envelope, checks, locators, references (notes), proposals, review reports, capability manifests, the layout of a project. | none | `src/index.ts`; also `./notes`, `./tree-watch` | `src/*.test.ts` |
| `formats` | File formats with no I/O: ids and sniffing, viewer associations, CSV, LaTeX (outline, grammar, labels, bibliography), chart files and reading a chart from its drawing, text anchors and changes. | none | `src/index.ts` | `src/*.test.ts` |
| `ledger` | The research record: `FileLedger` (transactions, recovery, drift, reindex), claims and their writes, drafts, comments, open problems, lineage and impact, handoff. | `core` | `src/index.ts` | `src/*.test.ts` |
| `library` | Libraries of references: ingestion and admission, identity and merges, BibTeX, full-text assets, text and retrieval indexes, keywords, concepts and taxonomy, annotations, bibliometrics, retractions. | `core`, `ledger` | `src/index.ts`; also `./keywords`, `./network-groups`, `./annotations` | `src/*.test.ts` |
| `discovery` | Provider connectors, the query language, the discovery run with coverage, credentials, full-text acquisition, Crossref, ORCID, ROR and GROBID clients. | `library` | `src/index.ts` | `src/*.test.ts` |
| `writing` | Manuscripts bound to the ledger: placeholders resolved from recorded revisions, `.bib` generation and check, document schema, checks before submission (`src/submission/`), voice measures. | `core`, `formats`, `ledger`, `library` | `src/index.ts` | `src/*.test.ts` |
| `compute` | Runs of commands: `ComputeService`, grants, the local sandbox, environment descriptors, isolation posture. | `ledger` | `src/index.ts` | `src/*.test.ts`, `local.test.mjs` |
| `driver` | Agent sessions: `SdkDriver` (Pi SDK), `ScriptedDriver` (replay), dialog and confirmation types, the provider catalog, plugin packages. | none | `src/index.ts`; also `./catalog` | `src/*.test.ts` |
| `harness` | The agent's tools and what they need: Pi extensions, capability manifests and lazy exposure, helper roles, review lenses, PDF text extraction, embeddings, stores for discovery and reviews, the application's folders. | `compute`, `core`, `discovery`, `formats`, `ledger`, `library`, `writing` | `src/index.ts`; Pi loads `extensions/*.js`, `prompts/`, `skills/` | `src/*.test.ts`, `src/delegation/*.test.ts`, `extensions/*.test.mjs` |
| `workbench-server` | The server: protocol schemas, dispatcher, one service per domain, the Python kernel bridge, LaTeX build, transports (MessagePort and loopback HTTP). | all of the above except `cli` | `src/index.ts`; also `./protocol`, `./browser`, `./utility-entry` | `src/*.test.ts` |
| `workbench-app` | The desktop application: Electron main process and preload, the React renderer, packaging. | `formats`, `library`, `workbench-server` | `src/main/main.ts` (Electron), `src/renderer/main.tsx` (page) | `test/*.test.ts` |
| `cli` | The `research` command: `check`, `handoff`, `build`. | `ledger`, `writing` | `src/bin.ts` | `src/*.test.ts` |
| `tests/ui` (`@kinquiria/ui-tests`) | Playwright suite of the application and of the mockups, the parity gate. | `workbench-server` (built) | `playwright.config.ts` | `src/*.spec.ts`, `src/*.test.ts` |

## Commands that every package has

```sh
pnpm --filter @kinquiria/<name> typecheck     # tsc --build
pnpm --filter @kinquiria/<name> test          # compile, then node --test
```

`workbench-app` adds `build`, `start`, `setup:electron`, `i18n:extract`, `i18n:check`, `package:linux` and
`package:linux:dir`, `package:windows` and `package:mac` (each made on its own system). `tests/ui` has `test:ui`, `fixtures:check` and `fixtures:download`.

## Build output

`tsc --build` writes each package's `dist/`. Packages import each other through their `exports` map, which
points at `dist/`, so a dependency must be compiled before its dependant; `tsc --build` follows the project
references in the root `tsconfig.json` and does this by itself. The renderer is bundled by Vite into
`packages/workbench-app/dist/renderer/`.

## Third-party runtime dependencies

Kept few on purpose. `core`, `formats`, `ledger`, `discovery`, `writing` and `cli` have none.

| Package | Uses |
| --- | --- |
| `library` | `franc-min` (language detection) |
| `compute` | `@anthropic-ai/sandbox-runtime` (the command sandbox) |
| `driver` | `@earendil-works/pi-coding-agent` (the Pi SDK) |
| `harness` | `pdfjs-dist` (PDF text), `@huggingface/transformers` (embeddings, loaded only when a model is installed), `yaml` |
| `workbench-server` | `h5wasm` (HDF5), `sharp` (images), `@resvg/resvg-js` (SVG to PNG), `@lydell/node-pty` (terminals) |
| `workbench-app` | Electron, React, Vite, Monaco, xterm.js, pdf.js, xyflow, KaTeX, react-markdown, ProseMirror, Lingui, IBM Plex fonts |

SQLite is Node's built-in `node:sqlite`. The licences of what is shipped are recorded in
[ADR-0069](../decisions/0069-licences-of-shipped-dependencies.md).

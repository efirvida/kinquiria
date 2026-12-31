# ADR-0069 — Licences of the dependencies the application ships

**Date:** 2026-12-08
**Status:** Accepted for the first version (checked against `pnpm licenses list --prod`, the packages' own LICENSE files and the upstream repositories)
**Related:** [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md) (Jspreadsheet CE), [ADR-0066](0066-first-version-scope.md), `tests/ui` mockup rules

## Context

The first release ships third-party code. Before tagging 0.1.0 the licences of the production dependencies were listed, and the ones that need a decision or a note were looked at one by one.

## Decision

1. **Permissive licences are accepted without further record:** MIT (213 packages), Apache-2.0 (47), ISC (18), BSD-3-Clause (15), BlueOak-1.0.0, 0BSD, Unlicense, and the dual licences `MIT OR Apache`, `MIT OR CC0-1.0`. The named libraries of the first version are all of these: Monaco 0.58.0 (MIT), pdf.js `pdfjs-dist` 6.4.299 (Apache-2.0), `@llamaindex/liteparse` 2.17.0 (Apache-2.0), `franc-min` 6.2.0 (MIT), `@huggingface/transformers` 4.3.1 (Apache-2.0), `onnxruntime-node`/`-web` (MIT), `jspreadsheet-ce` 5.0.4 and `jsuites` 5.13.5 (MIT; the package carries a LICENSE file, and the upstream repository `jspreadsheet/ce` is MIT), `sharp` 0.35.5 (Apache-2.0), `sqlite-vec` (MIT OR Apache).
2. **Dual licences with a permissive choice** (`dompurify` MPL-2.0 OR Apache-2.0; `node-forge` BSD-3-Clause OR GPL-2.0): we take the permissive one (Apache-2.0 and BSD-3-Clause).
3. **`@img/sharp-libvips-linux-x64` is LGPL-3.0-or-later** (libvips and its dependencies, shipped as a prebuilt shared library that `sharp` loads). It is dynamically linked and unmodified, which LGPL-3.0 allows. The packaged application must keep the notice and the library replaceable (do not statically bundle it into a single binary); the licence text goes in the application's third-party notices.
4. **Ten packages publish no licence at all** (no `license` field, no LICENSE file): `@jspreadsheet/formula` 2.0.2 and the `@lemonadejs/*` components (calendar, color, contextmenu, dropdown, modal, rating, switch, tabs, topmenu), which `jspreadsheet-ce` and `jsuites` pull in. Their umbrella repositories are MIT (`jspreadsheet/ce`, `lemonadejs/lemonadejs`), but a package without a licence grants nothing by itself. **Decision for the first version: ship them, on the basis of the MIT umbrella, and record the gap as a risk.** Before the public release, the maintainer receives a short note to ask the upstream project to add the licence to each package (an issue on `jspreadsheet/ce`), and the third-party notices say "MIT, per the upstream repository". If upstream refuses or says otherwise, the CSV table editor (ADR-0060) is the part to replace.
   **Settled on 2026-12-23:** ADR-0072 removed `jspreadsheet-ce` and `jsuites`, and the ten packages with them. None is shipped, and no upstream request is needed.
4a. **`@llamaindex/liteparse` 2.17.0 is Apache-2.0 and carries a prebuilt native addon per platform** (one platform package, 23 to 41 MB, loaded at run time). It is an optional member of the PDF reader (ADR-0032): when it cannot be loaded the reader answers with `degraded: ["tables", "regions"]`.
5. **Python and R packages** installed by the environments feature (ADR-0061) are the person's own and are not shipped.

## Consequences

- Nothing blocks 0.1.0. One open item for the maintainer: the upstream licence request in decision 4.
- A licence check is cheap to repeat: `pnpm licenses list --prod --json`; a new `Unknown` or a copyleft entry (GPL, AGPL, LGPL other than libvips) in that list needs a line here before it is merged.

## Addition of 2026-12-09 — LTeX+ is fetched, not shipped

The grammar and spelling server of the manuscript editor is `ltex-ls-plus` 19.0.0 (the maintained fork of LTeX, GitHub `ltex-plus/ltex-ls-plus`, published 2026-11-23). **The application does not ship it and does not link it.** The person asks for it in Settings > Editor and LaTeX > Grammar and spelling, confirms, and the application downloads the release asset that bundles its Java runtime into `<app data>/tools/ltex-plus/` (`packages/workbench-server/src/ltex-tool.ts`), the same way it fetches Tectonic. It later runs it as a separate process over stdio. A download the person made on their own computer is not distribution by us; the licences are recorded because the tool is named in the product and its notices are shown.

Read in the downloaded `ltex-ls-plus-19.0.0-linux-x64.tar.gz` (`LICENSE.md`, `ACKNOWLEDGMENTS.md`, `jdk-21.0.10+7/legal/`):

1. **LTeX+ itself: MPL-2.0** (`LICENSE.md` is the Mozilla Public License 2.0; each source file carries the MPL header). A separate process we do not modify and do not redistribute: nothing to publish on our side.
2. **LanguageTool, inside it: LGPL-2.1-or-later.** The jars are in `lib/` (172 files), unmodified, replaceable by the person.
3. **The bundled Java runtime: OpenJDK 21.0.10+7, GPL-2.0 with the Classpath Exception and the OpenJDK Assembly Exception** (`jdk-21.0.10+7/legal/java.base/LICENSE` and `ASSEMBLY_EXCEPTION`). Running a program on it does not make that program GPL; we do not combine it with ours.
4. The other notices in `ACKNOWLEDGMENTS.md` are permissive: Eclipse LSP4J (EDL-1.0, also EPL-1.0), flexmark-java (BSD-2-Clause), Gson, Jansi and Picocli (Apache-2.0). They travel inside the downloaded tree.
5. The release's own `LICENSE.md`, `ACKNOWLEDGMENTS.md` and the JDK's `legal/` folder are kept in the folder the application makes, unchanged, so the notices travel with the tool. A later change that **ships** the archive inside the installer, or bundles a Java runtime of ours, reopens this: then the third-party notices must carry the MPL-2.0, LGPL-2.1+ and GPL-2.0+CPE texts and the source offer.

Pinned release: linux-x64 321,007,604 bytes, sha256 `17a8e662…0d80b` (the sha256 GitHub publishes for the asset, also computed on the downloaded file); the other five platforms' sizes and sha256 are in `ltex-tool.ts`. Hosts contacted: `github.com`, which redirects to `release-assets.githubusercontent.com`.

## Addition of 2026-12-10 — LTeX+ is run, and no dependency is added for it

The application now starts the LTeX+ it fetched (above) as a child process and speaks to it over its standard input and output: `packages/workbench-server/src/ltex-checker.ts` (the process) and `lsp.ts` (the protocol).

1. **No new dependency.** The Language Server Protocol client is written here (about 250 lines: the `Content-Length` framing, requests with their answers and cancellation, notifications both ways, the requests the server makes of its client). The workspace was searched first (`node_modules/.pnpm`): it holds no LSP or JSON-RPC library (`vscode-jsonrpc`, `vscode-languageserver` and the like are absent), and a library for the five messages LTeX+ needs (`initialize`, document sync, `executeCommand`, `codeAction`, the configuration it pulls) would be a larger surface than the client. `package.json` of `workbench-server` is unchanged.
2. **The licence position of 1–5 above is unchanged.** LTeX+ stays a separate process, unmodified, started from the folder the person's own download made; nothing of it is linked into the application or shipped in the installer. The text it is given is the manuscript's, over a pipe, and no part of it leaves the computer: LTeX+ is started with `ltex.languageToolHttpServerUri` empty (the checker runs inside the process), with an environment of only the paths it needs (no tokens, no proxies), and was observed holding no network socket (`tests/live/electron-grammar.mjs`).
3. **Monaco (MIT) is used through three of its internal modules** (`editorExtensions`, `codeActionController`, and the quick-fix trigger) to get the Ctrl+. quick fix without the refactor, source and organize-imports actions that `codeActionContributions.js` also registers; the version is pinned (0.58.0) and `ui/TextEditor.tsx` says to read them again at each upgrade. The editor's chunk is 3,300,110 bytes with it; the warning limit of `vite.config.ts` and the budget of `test/vite-build.test.ts` went from 3.30 to 3.40 MB.
4. **The process is bounded**: one at most per project, started by the first check and never at project open, stopped after `LTEX_IDLE_MINUTES` (10) without a check, at project and server close and when LTeX+ is removed, restarted after a crash at most `LTEX_MAX_RESTARTS` (3) times in a row. It holds about 1.2 GB resident while it runs (measured on linux-x64 with the English and Spanish models loaded).

## Addition of 2026-12-25 — h5wasm reads HDF5 files (ADR-0060 §10)

The viewer of `.h5` and `.hdf5` files reads them in the server with **`h5wasm` 0.11.1** (GitHub `usnistgov/h5wasm`), the HDF5 C library 2.3.0 compiled to WebAssembly. It is a production dependency of `packages/workbench-server` alone and has no dependencies of its own. No native binary is added: the library is one `.wasm` inlined in a JavaScript module (`dist/esm`, 4.0 MB).

1. **Licence, read in the package's `LICENSE.txt`** (its `package.json` says `SEE LICENSE IN LICENSE.txt`, so `pnpm licenses list` shows it under that name and not under a known identifier):
   - h5wasm itself: the **NIST software statement**. Software made by employees of the United States government, not subject to copyright in the United States; it may be used, copied, changed and distributed, provided the whole notice is kept and NIST is acknowledged as the source. Permissive, with a notice to keep.
   - the HDF5 library inside it: the **HDF5 licence of The HDF Group** (BSD-3-Clause in form: redistribution in source and binary with the copyright notice, the conditions and the disclaimer; no use of the names to endorse). It carries a further notice for the parts made at Lawrence Berkeley National Laboratory, of the same kind.
   Both are accepted under decision 1's rule (permissive). What they ask is that their notices travel with the application: `LICENSE.txt` is shipped as it is inside `node_modules/h5wasm/`, and the third-party notices of the application name NIST and The HDF Group.
2. **What is shipped of it.** Only `dist/esm` is loaded. `electron-builder.yml` leaves out the package's other builds (`dist/node`, `dist/iife`), its sources and its tests: about 10 MB less.
3. **Which build, and why.** The package has a build for Node (`h5wasm/node`) that gives the library the file system of the computer. It is **not** used: an HDF5 file can name other files (a link to another file, values kept in another file, a table made of other files), and with that build a file somebody sent could make the application read any file of the computer and show its bytes as numbers. `hdf5.ts` uses the build with a file system in memory and puts in it the one file that is open, whose bytes are read from the disk as the library asks for them. Checked with a file that names `/etc/hostname` as the place of its values (`src/fixtures/hdf5-kinds.h5`, `hdf5.test.ts`).
4. **Not shipped:** `h5wasm-plugins` (an optional peer: the LZF, Blosc, Zstandard, LZ4 and other filters). A table packed with one of them says that it could not be read. Adding it later needs a line here (its filters have licences of their own).

## Addition of 2026-12-29 — npm is shipped

`npm` 12.2.3 is a dependency of the driver ([ADR-0110](0110-the-person-says-which-models-may-do-each-work.md)): it installs the plugins that add providers. It is **Artistic-2.0**, which lets an unmodified copy be given with other programs. It is one package that carries its own dependencies with their notices in its `node_modules`, and it is run as a process of its own. It is not changed; a changed copy would have to say so.

## Addition of 2026-12-30 — The notices are inside the application

A package that goes into the window's bundle leaves its licence file behind, and MIT, ISC, BSD and Apache-2.0 all ask that their text goes with every copy. So the build makes the list of what the application carries (`packages/workbench-app/scripts/licences.ts`): every package the server needs, every package a module of the bundle comes from, and Electron. **Settings › About › Advanced › Licences › "Licences of the components inside…"** shows it, searches it and saves it as one file.

1. The list is made from the packages themselves at each build. Nobody keeps it by hand, and a new dependency is in it the first time it is built.
2. A package that brings no licence file shows what its README says about its licence, which is where the authors and, for libvips, the libraries inside it are named, followed by the standard text of the licence it declares (`scripts/licence-texts/`). LGPL-3.0 is there with the GPL-3.0 it refers to, as decision 3 asks.
3. On 2026-12-30: 409 components. Two have no text, `spdx-exceptions` (CC-BY-3.0) and `spdx-license-ids` (CC0-1.0), which are lists of names of licences.
4. The list is a piece of the interface of its own (about 520 kB), read only when a person opens it.

## Addition of 2026-12-31 — resvg is shipped

`@resvg/resvg-js` 2.6.2 is a dependency of the server ([ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md), amendment of the same day): it makes the PNG of an SVG. It is **MPL-2.0**, whose conditions are of the files under it: they are given unmodified, and their source is where the package says. It comes built for each system as an optional package (`@resvg/resvg-js-<system>`), of which each installer carries its own. A changed copy of it would have to be published; this one is not changed.

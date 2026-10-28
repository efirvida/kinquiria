# Replacing GROBID: evaluation of PDF structure engines

**Date:** 2026-10-27. **Status:** analysis for the owner's decision; nothing here is benchmarked on our library except GROBID. Claims about the alternatives come from their public documentation and issue trackers (cited at the end) and are marked *unmeasured*.

## 1. What GROBID does for us today

GROBID is used for three different jobs. A replacement must cover each one or declare it unavailable.

| Job | Code | Consumer |
| --- | --- | --- |
| **Full-text structure**: sections, paragraphs, figures, tables, formulas, each with PDF pages and coordinates | `harness/src/structure-tool.ts` → asset `application/tei+xml` (derived from the PDF) → `library/src/text.ts` `grobid-tei@1` → `ExtractedText.blocks` | retrieval index (`library/src/retrieve.ts`), locators (ADR-0006), the Reader |
| **Header metadata** (title, DOI, authors, year) of an unknown PDF | `harness/src/folder-import-tool.ts` (`grobidFulltext` + `parseGrobidReferences` on `<teiHeader>`) | folder import, admission of a PDF as a source |
| **Reference list** of a PDF when the publisher deposited none | `harness/src/pdf-references.ts`, `discovery/src/grobid.ts` (`grobidReferences`, `parseGrobidReferences`) | "Follow the references" (ADR-0010) |

Other touch points: `workbench-server` (`library-service.ts`, `import-tasks.ts`: network grant makes GROBID `unavailable`), Settings → Tools and Sources (a `GROBID` row, `Unavailable` install action), `core/src/locator.ts` (extractor id `grobid@0.9.1`), README and ADR-0006/0010/0013 text.

### The seam already exists, one level too low

The downstream code does **not** read TEI. It reads `ExtractedText`: `text` plus `blocks` (`kind`, `section`, `start`, `end`, `pages`, `coords`), registered by media type in `library/src/text.ts` (`registerTextExtractor`). The PDF-side `pdf-poppler@1` and the TEI-side `grobid-tei@1` already produce the same shape.

The coupling to GROBID is in three places that bypass that seam:

1. `structure-tool` and `folder-import-tool` call `grobidFulltext` directly and store TEI as the intermediate asset.
2. Header and reference parsing read TEI XML (`parseGrobidReferences`).
3. Status names (`grobid_unavailable`), tool ids and UI rows carry the engine's name.

A new engine therefore needs one new port (below), not a rewrite of retrieval, locators or the Reader.

## 2. Proposed architecture

```
                      ┌────────────────────────────────────────────┐
 library_import_folder │            PdfStructureProvider (port)     │
 structure_tool        │  id, version, availability()               │
 pdf_references   ───▶ │  structure(pdf) → StructureResult          │
                       │  header(pdf)    → Header | unsupported     │
                       │  references(pdf)→ Reference[] | unsupported│
                       └───────┬──────────────┬──────────────┬──────┘
                               │              │              │
                       GrobidProvider   PdfjsProvider   DoclingProvider
                       (Java/REST)      (Node, in-proc) (Python sidecar,
                                                         optional tool)
                               │              │              │
                       TEI asset        JSON asset      DoclingDocument JSON asset
                               ▼              ▼              ▼
                       TextExtractor per media type  (grobid-tei@1 | pdfjs-layout@1 | docling-json@1)
                                              │
                                  ExtractedText { text, blocks[kind, section, start, end, pages, coords] }
                                              │
                       retrieval index · locators (ADR-0006) · Reader · library_retrieve
```

Rules that keep the rest unchanged:

- **The raw engine output is stored as an asset** `derivedFrom` the PDF with the engine and version as `extractor` (as now with TEI). The text asset is derived from it. Offsets are never read against another extraction (already an invariant in `text.ts`).
- **Capabilities are declared, not assumed.** A provider that cannot read references returns `unsupported`, and the caller says so (the app already degrades honestly: *"without DOIs they are kept as text"*). Nothing is guessed.
- **Block geometry is mandatory** for structure providers (ADR-0006: *"a plain-text dump is not sufficient"*). A provider that cannot give `pages` and `coords` may supply text but is not a structure provider.
- **Status and ids are engine-neutral** (`engine_unavailable`, `structure@<engine>-<version>`); the engine's name appears only where a person chooses or reads provenance (Settings → Tools, trace).
- **UI is untouched** until the owner supplies a mockup change: the Tools and Sources pages carry a `GROBID` row, and CLAUDE.md rule 1 forbids changing it on our own.

## 3. Candidates

| | GROBID (today) | MarkItDown | Marker | Docling (not on the list; already named in ADR-0004/0006) | pdfjs-dist (Node) |
| --- | --- | --- | --- | --- | --- |
| Runtime | Java, REST, container | Python | Python + PyTorch | Python + PyTorch | none (JS, runs in the Electron utility process) |
| Licence | Apache-2.0 (calls GPL `pdfalto` as a process) | MIT | Weights: modified OpenRAIL-M, free for research/personal/small organisations, paid above a revenue threshold; **code licence is reported inconsistently (GPL in one place, Apache-2.0 in another): verify before any decision** | MIT code; layout/table models MIT; formula model `cdla-permissive-2.0` | Apache-2.0 |
| Geometry (pages, boxes) | Yes, TEI `coords`, CropBox-relative | **No** | Yes (blocks, JSON) | Yes, provenance with page and bounding box per item | Yes, per text item (position/size), no structure |
| Sections/headings | Yes | Weak: its PDF path is `pdfminer`, text only | Yes | Yes (layout model) | **No**, must be rebuilt by heuristics |
| Tables | Rows/columns as text (seen in our run: caption plus tab-separated rows) | Reported absent for PDFs (open issue) | Yes | Yes, TableFormer: cells, spans, headers | **No** |
| Formulas | Linear text (our run: `m( u -vr + wq) = ∑ i X i , (1)`), numbered | Unicode symbols only, no LaTeX | LaTeX | Optional LaTeX through a formula model, off by default | **No** (glyph text) |
| Two-column reading order | Good (in our M0 work on two-column journals) | Poor, reported garbling on academic PDFs | Good | Good | Content-stream order; columns must be re-ordered by us |
| Header metadata / references parsing | **Yes, its core strength** | No | No | No (reference *text* only) | No |
| Speed | Our run: 4–22 s per paper warm (first calls 110–120 s while the JVM warmed up); M0 round 2 measured 2.7–29 s | Fast (text only) | Slow on CPU, wants a GPU *(unmeasured)* | Reported much slower than GROBID on CPU in a public comparison *(unmeasured here)* | Fast (milliseconds per page) *(unmeasured)* |
| Size to ship | Image 1.2 GB (Java + models) | tens of MB | multi-GB (torch + weights) | multi-GB (torch + models); a lightweight install is an open request upstream | ~10 MB |
| Packaging | Container, not embeddable | PyInstaller works, but the output is not usable here | Heavy | Heavy; PyInstaller specs exist in the wild with torch and OCR collected by hand | Trivial |
| Maintenance for us | Low code, heavy runtime | Low code, wrong output | High (licence, GPU) | Medium: adapter plus a sidecar lifecycle | **High**: we own a layout engine |

### Verdicts

- **MarkItDown: rejected for scientific PDFs.** Its PDF path discards geometry, so it cannot satisfy ADR-0006, and the reported table and formula limits go against ADR-0004's own tables-are-not-Markdown rule. It remains useful for Office formats, where it has no geometry requirement.
- **Marker: rejected as a bundled engine.** Model weights cannot be redistributed freely and our users are individuals and institutions of any size; the code licence needs verification; the install is the heaviest of all.
- **Docling: the only candidate that matches GROBID's structure output** (sections, boxes, tables with cells, optional LaTeX). It does not do bibliographic header or reference parsing.
- **pdfjs-dist: not a structure engine**, but a good *floor*. It gives text with positions, runs in Node, and could replace Poppler (`pdftotext`, `pdfinfo`) too, which is a native binary the user would also have to ship.

## 4. Deployment in Electron

**Python as a sidecar**

- Installer: adding torch and models puts the installer in the gigabytes, with one build per OS and CPU architecture. Not bundling and provisioning on first use (as Settings → Tools already designs it for TeX, kernels and GROBID) keeps the installer small and moves the weight to an explicit, consented download.
- IPC: a local HTTP or stdio JSON-RPC sidecar fits our server-in-a-utility-process design. `child_process` per file pays model load on every call (seconds), so a long-lived sidecar with a queue is needed; that adds lifecycle, crash recovery and port confinement to maintain. gRPC buys nothing over JSON over a loopback socket for file-sized requests.
- Cross-platform: PyInstaller/Nuitka with torch need hand-collected native libraries and are brittle across macOS Intel/ARM, Windows and Linux. A managed environment created at provisioning time (a pinned `uv` environment under `~/.gentle-science`) avoids freezing at all.

**Node.js in-process**

- Zero installer impact, no IPC, works offline and in CI.
- Precision limits (this is where it fails the ADR-0006 and ADR-0004 bar by itself): no semantic structure (headings, captions, figure/table/formula zones), no table cell recovery, no formula transcription, column reading order by our own heuristics (the coordinate bug from M0 round 2, CropBox against MediaBox, would be ours to keep fixing), and no header or reference parsing.

## 5. Recommendation

1. **Do not replace GROBID with one engine.** Define the `PdfStructureProvider` port and ship two tiers behind it:
   - **Floor, always available, in Node:** `pdfjs-dist` producing text blocks with `pages` and `coords`, flagged `degraded: structure-limited` (no tables, no formula text, no section tree beyond font-size heuristics). This also removes the dependency on Poppler binaries.
   - **High fidelity, optional, provisioned:** Docling as a Python sidecar in a managed environment, offered in Settings → Tools like TeX and kernels (ADR-0013 lists GROBID among the system-wide tools provisioned there). GROBID stays as a second provider for users who already run it, and as the reference for header and references until something replaces it.
2. **Header and reference parsing:** these stay GROBID-only for now. For end users without it, rely on what already exists: publisher/Crossref/OpenAlex references first, then the explicit *unavailable* state. Replacing this job needs its own spike (a CRF/regex reference parser in Node, or a Docling-text plus Crossref reference lookup); it is not covered by any candidate above.
3. **Reasons:** it matches the stack we already designed (local-first escalation, tools provisioned on consent, honest degradation) and the invariants (geometry, provenance, no silent substitution); it removes Java and Docker from the *default* installation without giving up table and formula fidelity for people who want it.

## 6. Migration plan (each step shippable, behaviour unchanged until the last)

1. **Fix first:** `retrieve-tool.ts:62` picks the TEI as the text asset in a GROBID version and then skips it (found on 2026-10-27), so GROBID text never reaches retrieval. Select `mediaType === "text/plain"`. Without this no engine comparison through the app is valid.
2. **Port and neutral names:** introduce `PdfStructureProvider` in `packages/library` (types only); wrap the existing code as `GrobidProvider` with no behaviour change; rename statuses to `engine_unavailable`; keep `grobid-tei@1` and stored TEI assets readable forever (old libraries must still open).
3. **Move direct callers behind the port:** `structure-tool`, `folder-import-tool`, `pdf-references` take a provider; header and reference capabilities declared separately.
4. **Evaluation harness (the spike):** run `pdfjs`, Docling and GROBID over the same 24 PDFs of the `test` library and compare, per paper: blocks by kind, pages covered, tables with cell structure, formulas, reading order on the two-column papers, seconds per page, locator round-trip (ADR-0006), and retrieval recall on `queries-library.json`. Decide on numbers, not on this document.
5. **Implement `PdfjsProvider`** (floor) and make it the default when no other provider is available; replace Poppler in `pdf.ts` only if the locator round-trip holds.
6. **Implement `DoclingProvider`** as a sidecar behind Settings → Tools provisioning. The mockup (`settings-tools.html`) needs the owner's change for a Docling row; until then the row cannot be added.
7. **Retire the Docker/GROBID default** from README and the devcontainer's default path once the floor tier passes step 4; GROBID remains supported, not required.

## 7. Open questions for the owner

- Is a degraded floor acceptable for end users who never install the optional tool, given that tables and formulas would then be only caption and glyph text?
- Marker's code licence and Docling's formula-model terms need a first-hand read before anyone bundles them.
- A mockup change is needed for the Tools and Sources rows; I will not edit them.

## Sources checked on 2026-10-27

- Marker: `github.com/datalab-to/marker` README and `MODEL_LICENSE` (modified OpenRAIL-M; code licence stated differently in two retrieved versions).
- MarkItDown: issues #1419 (tables in PDFs absent), #293, #1845 (academic PDF output), discussion #1305 (math), PR #139 (pdfminer text only).
- Docling: PyPI `docling` (MIT), `docling-ibm-models` (MIT), model catalog and enrichments pages, CodeFormula model card (`cdla-permissive-2.0`), discussion #622 (GROBID vs Docling timing), issues #425 and #2393 (ONNX and lightweight install requests).
- pdf.js: issues on `getTextContent` word and reading-order limits.
- Local evidence: `experiments/m0-r2/report.md`, the 2026-10-27 GROBID run over the `test` library, `experiments/rag-spike/`.

## pdfjs-text@1 against pdf-poppler@1

**Date:** 2026-10-28. `pdfjs-text@1` (`packages/harness/src/pdfjs-text.ts`, `pdfjs-dist` 6.4.299, Node only, no binary) is now the default reader of `application/pdf` for new extractions. `pdf-poppler@1` stays registered under its id so text assets it made are still reproduced; every reproduction goes through `extractTextWithAsync(asset.extractor, …)`, so an asset is read by the extractor it names, never by whatever is the default (a missing extractor gives `not_extracted` naming it). Measured over the 24 PDFs in `/tmp/oxide-pdfs` (the `test` library), one process, one paper after another, the machine not idle; read-only. The scripts are throwaway (`/tmp/pdfjs-trial`), not in the repository.

**Text.**

| | pdfjs-text@1 | pdf-poppler@1 |
| --- | ---: | ---: |
| Papers read | 23 of 24 | 23 of 24 |
| Failures | S-0002: 100-page limit (`PDF_LIMITS.maxPages`) | the same paper, the same limit |
| Baseline words found (distinct, length ≥ 4, line-end hyphens joined; 23 papers) | mean 98.8%, median 99.4%, minimum 90.4% (S-0035) | reference |
| Word volume against poppler | median 1.000 | 1.000 |
| Seconds per paper | median 1.14, maximum 4.26, 32 s for the 23 | median 2.58, maximum 6.48 |
| Blocks | 6601 (419 headings) | one per page |

Four papers are under 98.3%: S-0035 90.4%, S-0012 95.3%, S-0026 98.1%, S-0014 98.2%. For S-0035 the words poppler has and pdfjs lacks are mostly poppler's own run-together words (`thethese`, `tionsystem`, `athe`), so a share of the gap is the reference's error, not a loss; this was read on one paper, not measured. The earlier figures (98.6% coverage, 0.79 s median) came from `experiments/pdf-eval`, a different run and machine load: the same order, not the same number. Time is comparable only in order of magnitude: pdfjs runs in this process (the fake worker blocks the event loop while it parses), poppler in child processes.

**Retrieval** (lexical only, no vectors, `retrieveFromIndex` over an index built from each engine's texts of the same 24 PDFs; the 42 queries of `/tmp/rag-eval-ws/e2e-results.json`, counting the 24 positive base queries, of which 20 have a gold source among the 24 PDFs; `limit` 30, top-5 counted in distinct sources):

| | pdfjs-text@1 | pdf-poppler@1 | stored library texts (`experiments/rag-eval/e2e-report.md`) |
| --- | ---: | ---: | ---: |
| Spanish question only, top-5 | 7 of 24 (top-1 5, MRR 0.240) | 7 of 24 (top-1 5, MRR 0.240) | 6 of 24 |
| `queries` = [Spanish, English], top-5 | **18 of 24** (top-1 12, top-3 16, MRR 0.594) | 20 of 24 (top-1 14, top-3 18, MRR 0.665) | 20 of 24 |

pdfjs misses Q02 and E01, which poppler finds (both engines miss Q09, Q14, M01, M02). Cause, tested: the pdfjs blocks are small (median 73 characters, tenth percentile 4) and `chunkExtracted` makes one chunk per block, so the terms of a question are split over several chunks and BM25 ranks the paper lower; poppler gives one block per page, which the chunker cuts in windows of 1200 characters. Merging consecutive paragraph blocks to about 600 to 1000 characters before chunking (a throwaway experiment, not code in the repository) gives 20 of 24 (top-1 13 to 14). Consequence: the chunker (`packages/library/src/retrieval-chunks.ts`, not touched here) should join adjacent paragraphs of a section up to its cap, and the extractor's paragraph splitting is worth tightening (the tiny blocks are mostly running headers, table cells and formula pieces). Until then retrieval over a fresh pdfjs import is two queries worse of 24 than over a poppler one, in this lexical test. Spanish-only is within noise (7 and 7 against the stored 6).

**What this does not show.** Reading order, headings and regions have unit tests on hand-written PDFs (one and two columns, a numbered heading, a CropBox offset, a page rotated 90°, offsets, corrupt and oversized files) but were not compared with a gold standard on the 24 papers: coverage counts words, not order. Section paths are heuristic (a numbered heading sits at the depth of its number, any other heading restarts the path), and front matter such as the author line can be taken as a heading. Tables, figures and formulas are paragraphs; captions are kind `caption`. No standard-font or CMap path is given to pdf.js, so a PDF that relies on a predefined CJK CMap may lose text; not tested.

**Remaining binary dependencies (not changed here).**

- `packages/harness/src/pdf.ts`: `poppler()` runs `/usr/bin/pdfinfo` and `/usr/bin/pdftotext` for `readPdf` (the page tools and locator verification: `-layout`, selected pages, `checkPdfLocator`, `PDF_FRAGMENT` checks) and for `pdfPagesText`.
- `packages/harness/src/acquire-tools.ts`: `extractPdfText` (the `pdf-poppler@1` reader, now legacy but still the only reader of text it made) calls `pdfPagesText`.
- `packages/harness/src/evidence.ts`: `readPdf` for evidence candidates and the check procedure `poppler-page-text-nfkc-whitespace@1`, which names poppler in the recorded check.
- Reproducing old `pdf-poppler@1` assets needs `pdftotext` while any library holds such text.
- Not poppler: `packages/workbench-server/src/files.ts` runs `git`; GROBID (`grobid-provider.ts`) is a network service. `folder-import-tool.ts` no longer depends on poppler's `page N` sections (it reads `block.pages`; one edit the owner approved).

Re-extracting a library with `pdfjs-text@1` makes a new text asset with other offsets; evidence already recorded against a poppler text keeps pointing at that asset, which stays readable while `pdf-poppler@1` is registered.

## Chunk merging (`chunks@2`, measured)

**Date:** 2026-10-28. `chunkExtracted` now merges consecutive small paragraphs (under 400 characters) of one section into one chunk up to a soft target of 600 characters (hard cap still 1,200); `CHUNKER_VERSION` is `chunks@2`, so existing indexes rebuild by themselves. A merged chunk takes `start` of its first block and `end` of its last (the stored text of that range, so a block skipped as too short inside it stays in the range), the regions of its blocks in order (the first 12; the rest are dropped so a chunk does not carry hundreds), kind `paragraph`. Tables, formulas, figures, captions and abstracts are never merged; a heading starts a chunk and joins the paragraph after it; paragraphs of 400 characters or more stand alone, as before.

**Measured** with `tests/live/chunk-merge-eval.mjs` (a throwaway script kept in `tests/live`, not product code): lexical only, top-5 of the 24 base positives in distinct sources, `limit` 30; (a) the pdfjs texts of the 23 readable PDFs in `/tmp/oxide-pdfs` in a temporary index, (b) the GROBID texts (23 `grobid-tei@1`, 3 `jats-text@1`, 5 abstracts) of a copy of `/tmp/rag-eval-ws/test`. "Before" is the same build with the merge switched off (`targetChars` 0).

| | pdfjs before | pdfjs target 800 | pdfjs target 600 | GROBID before | GROBID target 800 | GROBID target 600 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chunks | 4285 | 2235 | 2384 | 2481 | 2321 | 2351 |
| Spanish only, top-5 | 7 | 7 | 7 | 6 | 6 | 6 |
| `queries`, top-5 | 18 | 19 | 19 | 20 | **19** (loses Q02) | 20 |
| `queries`, top-1 | 12 | 14 | 14 | 10 | 11 | 10 |

The first try (target 800) regressed GROBID by one (Q02), so the target was lowered once to 600, as agreed, and not tuned further. At 600: GROBID unchanged (20 with `queries`, 6 Spanish-only, the same misses Q14, E01, M01, M02), pdfjs 19 of 24 (misses Q02, Q09, Q14, M01, M02), **not the 20 aimed at**: Q02 stays missed, E01 is recovered. The earlier throwaway experiment that reached 20 merged all paragraph blocks to 600 to 1000 characters without the 400-character rule; that rule is what keeps GROBID-sized paragraphs as they were. One run per configuration over a single 24-query set: one query is the resolution, so 18 to 19 is a small gain, not a proof.

## `@napi-rs/canvas` not installed

`pdfjs-dist` lists `@napi-rs/canvas` (a native Skia addon, for rendering only) as an optional dependency. `ignoredOptionalDependencies: ["@napi-rs/canvas"]` in `pnpm-workspace.yaml` (pnpm 11.1.1) tells pnpm never to resolve it; `pnpm install --lockfile-only --offline` ran offline and removed the addon's entries from `pnpm-lock.yaml` (the lockfile's uncommitted diff against `HEAD` went from 190 added lines to 68; all that remains is the pdfjs-dist entry). With the lockfile current, `pnpm install --offline --frozen-lockfile` did not delete the already installed copy from the virtual store (`node_modules/.pnpm/@napi-rs+canvas*`, still linked from `pdfjs-dist`'s directory; I did not remove it by hand); a fresh checkout does not install it. To prove text extraction does not need it, two PDFs (S-0001, S-0004) were extracted with `pdfjsTextExtractor` under a Node resolve hook that throws on any import of `@napi-rs/canvas`: both extracted (33,797 and 35,305 characters), the hook was never hit and pdf.js printed no warning, so there was nothing to silence. `pdfjs-text`'s own 16 tests pass.


## Low-fidelity layout provider (slice 1)

**Date:** 2026-10-28. Slice 1 of the bundled composite reader (ADR-0032 decision 6), with no change of any default import path. `lowFidelityProvider` (`packages/harness/src/lowfi-provider.ts`, id `lowfi`) is a `PdfStructureProvider`: a per-purpose router with the rules as data (`lowfi-rules.ts`): text, headings and embedded-image boxes from `pdfjs-dist`; tables (cells and boxes) and layout blocks from `@llamaindex/liteparse` 2.17.0 (an optional dependency, OCR off, no network); an image is a figure only with a `Fig. N` / `Figure N` caption within 1.5 text lines, otherwise it is kept as a low-confidence `image` entry that is not a figure; formulas and references are not served. A captioned table or figure takes the place of its caption block, so the text stays pdf.js's and nothing is said twice.

Its raw output is a stored asset, `pdf-layout@1` JSON (media type `ASSET_MEDIA_TYPE.pdfLayout`): per page the blocks with `source`, `confidence`, section path and regions, table cells, the members and versions, `degraded` and `notServed`. The text extractor `pdf-layout-json@1` (`lowfi-layout.ts`) only parses that JSON, with no engine import (tested in a child process in which `pdfjs-dist` and `@llamaindex/liteparse` cannot be resolved), so a stored text is reproducible on a machine where the native addon is missing. When liteparse cannot load or fails on a document, the provider answers with the pdf.js part and `degraded: ["tables", "regions"]`.

**Measured** with the pdf-eval harness (`adapters/lowfi.mjs` runs the provider, then parses its STORED raw output with the product parser; same `report.mjs` code and proxies as the ensemble rows; section "Low-fidelity layout provider (slice 1)" of `experiments/pdf-eval/report.md`), and with `tests/live/lowfi-eval.mjs` for retrieval. **23 of the 24 papers**: S-0002 has 179 pages and the product's 100-page limit (`PDF_LIMITS.maxPages`, the same one `pdfjs-text@1` has) stops it; the baseline columns are given on the same 23 papers.

| | lowfi | lowfi, liteparse missing | ensemble-router | ensemble-tuned | pdfjs alone | liteparse alone |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tables, caption-proximity recall | 60.6% (66/109) | n/a (no table regions) | 60.6% | 60.6% | n/a | 60.6% |
| Tables kept / beyond expected | 159 / 54 | 0 / 0 | 161 / 55 | 160 / 55 | 0 | 160 / 55 |
| Figures, caption-proximity recall | 61.3% (160/261) | 61.3% | 61.3% | 61.3% | n/a | 33.0% |
| Figures kept / beyond expected | 189 / 17 | 189 / 17 | 496 / 272 | 199 / 27 | 0 | 112 / 11 |
| Figures, count recall | 64.4% | 64.4% | 83.9% | 64.4% | 0% | 37.8% |
| Word coverage without the reference list | 98.7% | 98.6% | 98.6% | 98.6% | 98.6% | 97.9% |
| Blocks with an inside-page region | 99.3% | 99.3% | 99.2% | 99.2% | 99.2% | 100% |
| Median seconds per paper | 4.4 to 4.6 | 4.2 | 5.0 (sum of members) | 5.0 | 0.8 | 0.4 |

(The 24-paper figures of the earlier sections are the same for the baselines to the digit: router and tuned 60.6% tables, 61.3% figures, 98.7% coverage, about 5 s. The seconds were taken while other jobs ran; the same paper took 4.1 s and 8.0 s in two runs.)

Lexical retrieval, top 5 of the 24 base queries (`tests/live/lowfi-eval.mjs`, same method as the chunk-merge evaluation, `chunks@2`):

| | pdfjs (23 papers) | lowfi (23 papers) | GROBID |
| --- | ---: | ---: | ---: |
| `queries` = Spanish + English, top 5 | 19 | 19 | 20 |
| `queries`, top 1 | 14 | 14 | 10 |
| Spanish only, top 5 | 7 | 7 | 6 |
| Chunks | 2384 | 2527 | 2351 |
| Misses | Q02, Q09, Q14, M01, M02 | Q02, Q09, Q14, M01, M02 | Q14, E01, M01, M02 |

**Where it falls short of the router results, plainly:**

- It does not fall short on any of the proxies: tables, figures, coverage and regions equal the router and the tuned ensemble (the router's higher figure count recall, 83.9% against 64.4%, is the 272 extra images it keeps; the caption filter is the point). It does not *beat* them either, as the held-out comparison predicted.
- Retrieval is no better than the pdf.js text: 19 of 24, the same five misses. The layout text makes 143 more chunks (2527 against 2384: table and figure blocks) and gains no query. GROBID still has one more (20).
- Cost is 4.4 to 4.6 s per paper, not the 0.8 s of the pdf.js adapter: the product reader (`pdfjs-text@1`) takes 0.9 to 2.7 s, the image pass (`getOperatorList`, which decodes the images) as much again, liteparse 0.3 to 1.0 s. The text pass and the image pass each open the document (the text pass is `pdfjsTextExtractor`, reused as is); one shared pass would need a change in `pdfjs-text.ts`.
- Table noise stays: 159 tables kept, 54 beyond the expected count; 95 have no `Table N` caption in reach (low confidence, appended at the end of their page and kept in the text, as the ensemble kept them; `tables.keepUnlinked` in the rules). Their cell words are also in the pdf.js paragraphs, so numbers are said twice in the text. Not tested: dropping them, or dropping the covered paragraphs.
- Without liteparse the answer has no tables at all (`degraded: ["tables", "regions"]`). The 4.6% table caption-proximity of the "pure" pair in the earlier report came from pdf_oxide's tables, which is not a member here. Figures still come from the images (61.3%).
- 23 of 24 papers: a 179-page document is refused by the pdf.js text pass, exactly as today.
- Headings are pdf.js's, unchanged (rankings beyond first place were unstable on 12 papers). Nothing is measured on table *correctness*: the proxy counts captions near a detected region.
- Packaging: `@llamaindex/liteparse` 2.17.0 is 34.5 MB unpacked (its own package ships the linux-x64 binary), plus one platform package of 23 to 41 MB; published for linux-x64-gnu (32.6 MB), linux-x64-musl (40.5), linux-arm64-gnu (30.3), darwin-x64 (28.6), darwin-arm64 (26.3), win32-x64-msvc (26.4), win32-arm64-msvc (23.2). On disk here (pnpm, hardlinked) `du` is 33 MB for the main package and 24 MB for the linux-x64-gnu one.

**For slice 2 to decide:** how an import chooses the provider and where `registerPdfLayoutExtractor()` is called (it must run wherever a stored `pdf-layout@1` text can be read, before any `extractTextWith` by id); what happens to PDFs already imported with `pdfjs-text@1` (keep, or add a new version with other offsets, evidence stays on the old asset); a re-extraction path (`extractStructure` with `provider`); whether the page limit applies; whether the two pdf.js passes are merged; the footprint per platform above and what the installer does for a platform without the addon (the `degraded` answer is the fallback).

## Locator verification without Poppler (slice 1)

**Date:** 2026-10-28. **Nothing changes by default.** `packages/harness/src/pdfjs-page-text.ts` adds `readPdfPages(bytes, {signal, limits})` (page count and text per page with `pdfjs-dist`, same limits and error messages as `pdfPagesText`, every limit throws, nothing is truncated) and `readPdfWithPdfjs(request)` (the shape of `readPdf`, tagged `reader: "pdfjs"`). A second recorded procedure, **`pdfjs-page-text-nfkc-whitespace@1`**, sits beside `poppler-page-text-nfkc-whitespace@1` in `LOCATOR_PROCEDURES` (`pdf.ts`); `extractPdfClaims({reader})` and the `reader` parameter of `evidence_extract_claims` and `evidence_verify_locator` choose it, default `"poppler"`, and the check's `procedure` field says which reader judged. `checkPdfLocator` is unchanged but for the last limitation line (it names the reader). The old id, `readPdf`, `pdf-poppler@1` and the ledger are untouched.

**How the page text is made.** Lines and columns are those of `pdfjs-text.ts` (copied into the new file because that file is outside this slice; slice 2 should export them and delete the copy). One line per `\n`, columns read left then right, bands top to bottom. Differences kept on purpose: a hyphen at the end of a line is **not** removed and the lines are not joined (`inter-` / `national`), ligatures come as the PDF gives them (NFKC folds them when comparing), text rotated on the page is left out (Poppler reads it).

**Limits first.**

- 23 PDFs of one topic (wind-energy aeroelasticity and neighbours), one publisher mix, English; the 24th (S-0002) is over the 100-page limit for both readers and is not measured. 415 pages.
- Quotes are sampled by a script from one reader's own text, so the same-reader direction is biased towards passing; the cross-reader numbers are the point. Sampling is seeded (1) and the windows are 8 to 20 words from lines 4 to n-3 of a page (not the head or foot), so **any text** includes axis ticks, table cells, captions and the cover-page sidebar, which no one cites. **prose** keeps windows where 90% of the words are plain words; **one line** keeps windows inside one text line of the sampled reader.
- A real quote comes from a model reading one reader's text and is then checked by a reader, so the sampling is a model of that, not that. No quote was written by a person or a model; no PDF with a scan, a non-Latin script, a form or a damaged xref was in the set.
- Poppler is judged with `-layout`, as `readPdf` runs it (the real check). `pdftotext` without `-layout` (reading order, what `pdfPagesText` and the old `pdf-poppler@1` text use) is added as a reference.
- Word agreement uses distinct words of 4 or more letters or digits per page, lower case, NFKC.
- The script is `tests/live/pdfjs-locator-eval.mjs`; the full output and every failing quote (about 1,000, each with the reason found) are written to `/tmp/pdfjs-locator-eval/` and are not copied here. One run, one seed.

**Pages and words.**

| | |
| --- | ---: |
| Papers read by both | 23 of 24 |
| Papers whose page counts differ | 0 |
| Pages compared | 415 |
| Pages empty in one reader and not in the other | 0 |
| Poppler words (≥4) found in pdfjs | 99.21% (72,588 / 73,167) |
| pdfjs words (≥4) found in Poppler | 99.33% (72,588 / 73,078) |
| Read time, all 23 papers | Poppler 68 s (a process per page), pdfjs 29 s |

The lowest paper is S-0035 (95.3% / 96.2%, formula-heavy); the others are 98.4% to 100%.

**Quotes found on the same page (20 per paper, direction and kind; 23 papers).**

| Quotes from → looked for in | any text | prose | one line |
| --- | ---: | ---: | ---: |
| Poppler `-layout` → pdfjs | 355/460 = 77.2% | 373/450 = 82.9% | 297/323 = 92.0% |
| pdfjs → Poppler `-layout` | 355/460 = 77.2% | 361/451 = 80.0% | 317/329 = 96.3% |
| Poppler reading order → pdfjs | 297/460 = 64.6% | 350/453 = 77.3% | 339/367 = 92.4% |
| pdfjs → Poppler reading order | 301/460 = 65.4% | 353/452 = 78.1% | 291/326 = 89.3% |

Per paper (`-layout`; the quotes from Poppler found in pdfjs, and from pdfjs found in Poppler, of 20):

| Paper | Pages P/J | Words P→J | Words J→P | any: P→J | any: J→P | prose: P→J | prose: J→P |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S-0001 | 12/12 | 99.55% | 99.85% | 15/20 | 17/20 | 17/20 | 19/20 |
| S-0004 | 11/11 | 99.96% | 99.96% | 16/20 | 16/20 | 19/20 | 15/20 |
| S-0005 | 11/11 | 99.65% | 99.65% | 16/20 | 17/20 | 19/20 | 19/20 |
| S-0007 | 40/40 | 99.77% | 99.77% | 16/20 | 16/20 | 18/19 | 17/20 |
| S-0008 | 11/11 | 98.39% | 99.46% | 12/20 | 13/20 | 14/20 | 18/20 |
| S-0009 | 11/11 | 99.69% | 99.58% | 19/20 | 18/20 | 19/20 | 18/20 |
| S-0010 | 21/21 | 99.69% | 99.86% | 15/20 | 15/20 | 18/20 | 18/20 |
| S-0011 | 12/12 | 99.25% | 99.30% | 19/20 | 18/20 | 17/20 | 18/20 |
| S-0012 | 16/16 | 99.76% | 99.52% | 8/20 | 11/20 | 9/20 | 7/19 |
| S-0014 | 15/15 | 99.86% | 99.78% | 8/20 | 8/20 | 5/19 | 2/20 |
| S-0018 | 13/13 | 99.68% | 99.84% | 15/20 | 16/20 | 17/20 | 17/20 |
| S-0019 | 13/13 | 100.00% | 99.93% | 20/20 | 20/20 | 12/12 | 12/12 |
| S-0022 | 12/12 | 99.47% | 99.90% | 18/20 | 18/20 | 20/20 | 19/20 |
| S-0023 | 18/18 | 99.52% | 99.52% | 13/20 | 13/20 | 18/20 | 17/20 |
| S-0024 | 26/26 | 99.90% | 99.88% | 13/20 | 13/20 | 20/20 | 19/20 |
| S-0026 | 13/13 | 99.89% | 99.89% | 10/20 | 8/20 | 4/20 | 5/20 |
| S-0028 | 31/31 | 100.00% | 100.00% | 20/20 | 20/20 | 19/20 | 20/20 |
| S-0029 | 19/19 | 99.92% | 99.39% | 16/20 | 16/20 | 20/20 | 19/20 |
| S-0030 | 17/17 | 99.89% | 99.73% | 18/20 | 18/20 | 19/20 | 19/20 |
| S-0035 | 37/37 | 95.34% | 96.19% | 17/20 | 17/20 | 14/20 | 15/20 |
| S-0036 | 12/12 | 99.86% | 99.90% | 17/20 | 17/20 | 18/20 | 17/20 |
| S-0037 | 16/16 | 100.00% | 99.96% | 15/20 | 11/20 | 18/20 | 11/20 |
| S-0040 | 28/28 | 99.98% | 99.94% | 19/20 | 19/20 | 19/20 | 20/20 |
**Why quotes fail** (the first normalisation that makes the quote match, else where its words are; the two `-layout` directions, all three kinds together, 415 failures): word or column order 335 (81%: every word is on the page, in another order), spacing 47 (11%: a gap one reader sees and the other does not, inside a word or around a symbol), text differs 15 (4%: math and figures), math symbols or punctuation 14 (3%), hyphen or dash variants 4 (1%). Hyphenation is **not** a cause against `-layout` (0 failures: both keep the end-of-line hyphen); it is a main cause (17 to 30 per direction) against Poppler without `-layout`, which joins the word. The order failures seen in the printed quotes are of two kinds: (1) a window that crosses a line break on a two-column page. Poppler `-layout` puts both columns on one line, so a quote that is continuous in the paper is not continuous in its text, while pdfjs reads column by column; this is the likely reason *pdfjs → Poppler `-layout`* fails 20% on prose, and it would be a defect of the current procedure that the new one does not have (not isolated by a test here: it is read from the failing quotes). The reverse holds for windows that cross the gutter in Poppler's text. (2) Figure axes, tables and the cover-page sidebar ("View the article online…"), where either reader's order is arbitrary. Of the prose failures 16 of 77 and 11 of 90 are on page 1.

Within one line the readers agree 92% and 96% (`-layout`); what remains is word order across the gutter (23 and 9 quotes), spacing and symbols.

**Decisions through the real path** (`readPdf` / `readPdfWithPdfjs` then `checkPdfLocator`, one 8-word-or-longer line of Poppler's text that pdfjs also has, per paper, three cases: on its page, on another page, a fabricated sentence): 69 of 69 decisions agree in outcome **and** reason (pass, fail "elsewhere", inconclusive "nowhere"). This says the decision logic is the same given equal text; it does not say the texts are equal.

**Reading.** The word-level texts are equivalent (99.2%, no empty or missing pages). The quote-level equivalence is **not** high enough to call the readers interchangeable: a verbatim 8 to 20 word quote taken from one reader is found by the other 77% of the time over any text, 80 to 83% over prose, 92 to 96% within a line. Neither is a better judge: each fails quotes the other passes, mostly for column order, and the failures a person would meet are concentrated on multi-column pages and cover pages.

**What slice 2 must decide.**

1. When pdfjs becomes the default for new checks, and what the default is for a paper whose column layout makes `-layout` fail (the current procedure fails a continuous quote on a two-column page; it may be a reason to switch regardless of Poppler).
2. What happens to ledger entries recorded under `poppler-page-text-nfkc-whitespace@1`: they stay valid under their procedure (ADR-0001); decide whether a re-check under the new procedure is offered, whether it is a new check beside the old (two checks, two procedures) and what the claim shows when they disagree.
3. Whether both procedures run in parallel for a period (a quote is `pass` if either reader passes? both? the stricter shows) and who sees a disagreement.
4. The binary-free path on files pdfjs cannot open (corrupt xref it does not repair, encrypted, over 100 pages: it throws `could not read the PDF: …` or the same limit messages, no fallback): fall back to Poppler where it is installed, report `inconclusive`, or refuse.
5. Whether to make quote matching tolerant of the hyphen and spacing differences (a new procedure again, `core/locator.ts`), and whether the rotated text (left out here) matters.
6. Where the copy of the line and column code goes (export from `pdfjs-text.ts`), and whether `pdfPagesText` and `readPdf` get a pdfjs mode or this module stays the pdfjs side.

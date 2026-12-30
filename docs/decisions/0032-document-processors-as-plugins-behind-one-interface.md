# ADR-0032 — Document processors are plugins behind one interface; each purpose picks the best of them

**Date:** 2026-10-27
**Status:** Accepted (intent, 2026-12-10, acceptance review; to build before the first version is released). History: Proposed (design only; the maintainer's description, 2026-10-27)
**Implementation:** partial groundwork only. `PdfStructureProvider` in `packages/library/src/pdf-structure.ts` (whole-document structure, GROBID as its first provider in `packages/harness/src/grobid-provider.ts`); `BlockRegion` and `TextBlock.regions` in `packages/library/src/text.ts` (the coordinate contract: PDF points, origin at the top left of the page's CropBox, `y` downwards, one or more boxes per block); `TextExtractor` by media type in `text.ts`. No manifest, no capability routing, no plugin loader.
**Implementation (2026-12-10):** adds to the groundwork above a per-purpose router with a caption filter (`packages/harness/src/lowfi-provider.ts`) and GROBID offered on demand in Settings (`views/settings/Tools.tsx`). No manifest, no loader, no conformance suite in code; the measurement is under decision 6 below.
**Implementation (2026-12-26):** the bundled reader is `lowfi-reader@4`: its text follows the columns of the page and has the signs that the page shows (the amendment of that date in [ADR-0006](0006-structural-locators.md)). What versions 1 and 2 stored stays readable.
**Implementation (2026-12-27):** `lowfi-reader@5` and `pdfjs-text@5` also read the signs that a PDF gives no name, by their shape, and the tables set sideways on a page, with their place on it. Found by the measure of [ADR-0021](0021-measuring-our-own-recall-and-extraction.md).
**Implementation (2026-12-29):** `lowfi-reader@6` and `pdfjs-text@6` also read what the fonts of formulas call by the name of another sign: "≈" and "∼", the point of "0.85" (it was "0:85"), the slash of "3/4" ("3=4"), the comma, the plus ("z") and the brackets ("ð", "Þ"). See the amendment of that date in [ADR-0006](0006-structural-locators.md).
**Implementation (2026-12-30):** changes 1 and 2 of the acceptance review are built. Each purpose in `packages/harness/src/lowfi-rules.ts` names the measurement that gave it its source (versions, papers, date, result). The figures and tables found with no caption near are counted in the contents of the reader, in a closed group "Without a caption", and each one can be opened from there.
**Supersedes:** — (generalises the `PdfStructureProvider` port; narrows the GROBID dependency of ADR-0010 and ADR-0006's "for example GROBID TEI")
**Related:** [ADR-0004](0004-local-first-scientific-extraction.md) (local-first escalation, provenance, no implicit network or plugins); [ADR-0006](0006-structural-locators.md) (geometry is required); [ADR-0007](0007-grounded-retrieval.md) and [ADR-0018](0018-semantic-retrieval-accelerator.md) (what retrieval needs); [ADR-0013](0013-desktop-workbench.md) decisions 11 (viewer plugins by manifest), 27 and 28 (plugins in the app's own folder, no ambient config); [ADR-0021](0021-measuring-our-own-recall-and-extraction.md) (measure before choosing)

## Context

Checked on 2026-10-27 on the 24 PDFs of the `test` library, and against public documentation (not measured here unless said):

- **GROBID** gives the structure we use (sections, tables as text rows, formulas as linear text, figures as captions, each with page and coordinates) and is the only tool that parses the header and the references. It needs Java and, in practice, a container, which the maintainer will not ship.
- **pdf_oxide** (MIT/Apache-2.0, WASM 17.6 MB, no native dependency): 24 of 24 PDFs read, about 48 ms per page, per-character geometry, page rendering to PNG; headings found reliably in 3 of 23 papers. No references.
- **Docling** (MIT, Python, torch): the best structure seen (the real section hierarchy, tables with cells, pictures with boxes); 1.4 GB environment, 4.1 GB of memory, minutes per paper on CPU; formula text empty unless a further model is enabled.
- Not tried: LiteParse, pdf-inspector, MinerU, Marker, a vision model. Marker's weights and MinerU carry licence conditions that need a first-hand read. No tool parses references into fields except GROBID (and AnyStyle, CERMINE), so reference links need a resolver of our own (Crossref, OpenAlex, publisher XML).
- The maintainer's conclusions: retrieval needs text with page and section context, not tables or equations; a vision model can recover those later from the page region; a Python environment is acceptable (the app will have scientific environments), a Docker image is not; references matter for linking articles (A cites B, and the context of the citation).

No single engine is best at everything, and the best choice differs by purpose and will keep changing.

## Decision (proposed)

1. **Every document processor is a plugin behind one interface.** The text extractors the library has today (HTML, JATS, Elsevier XML, plain text), pdf_oxide, Docling, GROBID, a vision model and an external API are all processors. There is no second, "native" interface.
2. **Distribution is the only difference between them.** Three provisioning tiers, one interface:
   - *bundled* in the installer (pdf_oxide in WASM, the existing XML extractors, the Crossref/OpenAlex reference resolver, page and region rendering);
   - *on demand*, installed from Settings → Tools into the app's own folder (a Python environment for Docling or MinerU, a Node package for LiteParse, GROBID for those who run it);
   - *remote*, an external API, which needs an explicit grant (decision 8).
3. **A manifest declares what a processor offers.** At least: id and version; media types it reads; **capabilities** with their granularity (`document`, `page` or `region`); where it runs (in process, local process, network); what it needs (runtime, disk, memory, licence); its declared cost and latency class; whether data leaves the machine. Vocabulary of capabilities, open to extension: `text`, `layout` (blocks with kind and section), `regions`, `sections`, `tables`, `formulas`, `figures`, `references`, `header`, `citation_contexts`, `render`, `ocr`, `vision`.
4. **One output contract, owned by the library.** A processor returns its raw output (stored as an asset derived from the input, as today) and, in the library's own types, text blocks (`ExtractedText`) with `BlockRegion` in the declared coordinate system (top-left of the CropBox, PDF points), and **derivations**: records bound to a document, page or region (a table's cells, a formula as LaTeX, a figure's description) with the processor, version, settings, input hash and cost. Nothing downstream reads an engine's own format.
5. **Processors enrich; they do not replace.** The text that retrieval indexes comes from a layout/text processor. A table, formula or figure processor attaches a derivation to a region of that text; the index may add the derivation's text to the block (a formula's LaTeX), so retrieval stays text-only and never depends on the heavy processor. Two processors answering the same region are both kept and labelled; which one feeds the index is a routing decision, not a deletion.
6. **A composite processor fuses several readers into one answer (the maintainer's addition).** A processor may be made of member processors: it runs all of them on the same document and returns a single result built from the best of each, with the same interface as any other plugin. The default document reader of the app is such a composite over the simple readers (bundled and Node-native ones first). Rules of fusion:
   - *One canonical text.* The member with the best measured text coverage and reading order gives the canonical text and its offsets; the library's offsets and locators refer only to that text. Other members contribute **annotations aligned to it**, never a second text.
   - *Alignment key.* Page plus region overlap where both members have regions (`BlockRegion`); otherwise a text match on the page. A contribution that cannot be aligned is kept apart and marked unaligned, not forced in.
   - *Per purpose, a source of truth by measurement.* For example headings from the member whose section sequence is most consistent, regions from a member with layout blocks, tables and cell structure from a member that finds them, formulas from a member that reports them, references from the XML or the resolver. The choice per purpose is data (a table produced by the evaluation harness), not code, and it can change without touching the readers.
   - *Agreement raises confidence.* Where two members agree (the same table on the same page, the same heading text) the element is kept with higher confidence; where only one reports it, it is kept with that member named and a lower confidence; where members contradict, both are kept, one is marked preferred by the rule above.
   - *Provenance is per element.* Every block and derivation carries which member produced it, its version and its confidence, and each member's raw output is stored as its own asset, so a fusion can be recomputed when a better rule or member exists.
   - *Failure is partial.* A member that fails or is not installed removes only its contributions; the result says which purposes are degraded.
   A composite may contain other composites and any plugin, including an on-demand or remote one, under the grants of decision 8.
   Routing per purpose (which member to trust for what, and the fallback order when a member is missing) is the configuration of the composite, not a separate mechanism.
   **Measured outcome (2026-10-27, 24 PDFs of the `test` library, proxies not gold, rankings derived on one half of the papers and judged on the other):** the fusion machinery (alignment, agreement, confidence) adds almost nothing beyond choosing the best member per purpose. A tuned ensemble equals a plain router on every primary metric and never beats its best single member. What the composite does buy is routing by purpose and one filter: caption-based filtering of figures (27 figures beyond the expected count against 785 for a router that keeps every embedded image). Consequences for the bundled reader: (a) it is specified as a **per-purpose router with caption filtering**, with the fusion rules kept as data; agreement and confidence labels stay optional metadata, not a reason for complexity; (b) members by measured value: `pdfjs-dist` for text and headings (98.7% word coverage, most numbered headings in order), `liteparse` for tables and regions (caption-proximity recall of tables 60.6% against 4.6% for the pure JS/WASM pair; 100% of blocks with a region), `pdf_oxide` or an image source for figures behind the caption filter; (c) `pdf-inspector` adds nothing once `liteparse` is a member (it only adds figure candidates) and is dropped from the bundled set; (d) `unpdf` is redundant with `pdfjs-dist`; (e) the only native addon the bundled reader needs is `liteparse` (about 32 MB per platform, +0.4 s per paper); without it the bundled reader has no usable tables. Limits: 12 papers per half, rankings beyond first place are unstable, figure ranking is a tie between two engines, and the table proxy counts captions near a detected region, not table correctness. High-fidelity plugins (Docling: table recall 97.3% on 4 papers; GROBID: formulas and figures) remain the way to go beyond this.
   **Slice 1 of the bundled reader built and measured (2026-10-28, 23 of 24 PDFs):** the `lowfi` provider (`packages/harness/src/lowfi-provider.ts`: pdfjs for text and headings, liteparse optional for tables and regions, image boxes kept as figures only with a caption nearby; raw output stored as a `pdf-layout@1` asset and read by an extractor that imports no engine, so a missing native addon never makes a stored text unreadable) reproduces the router's proxies (table caption-proximity 60.6%, figures 61.3%, word coverage 98.7%) but its lexical retrieval is the same as plain `pdfjs-text@1` (19 of 24 with `queries`, the same five misses; GROBID 20), it costs about 5 times the time (4.4 to 4.6 s per paper against 0.8 s) and ships a native addon of 34 to 75 MB per platform. Decision: `pdfjs-text@1` stays the default reader for imports; `lowfi` is an optional processor enabled on demand for reading, regions and later vision recovery, not for retrieval. Not decided here and left for the processor port: how an import chooses a provider, what happens to PDFs already imported, a re-extraction path, and what the installer does on a platform without the addon.
7. **When it runs is part of the policy.** Cheap bundled processors run on import. Expensive ones (minutes per paper) run in a background queue with a budget, cancellation and a progress record, or on demand for one document or one region (the vision case). A missing optional processor degrades to the next in the policy and the result says so (`degraded`), as retrieval already does.
8. **Safety follows ADR-0004 and ADR-0013 decisions 27 and 28.** Plugins live in the app's own folder; installation never runs scripts; a processor runs behind a process boundary with declared paths, resource limits and a time limit; no implicit network. Sending a document or a crop to a remote processor needs a recorded grant naming the destination and the data, and the interface states that the document leaves the machine.
9. **GROBID becomes one more processor,** on demand, no longer the assumed engine. The `PdfStructureProvider` port becomes the `text` + `layout` capabilities of this interface; its existing providers and tests keep working. Stored TEI assets and the `grobid-tei@1` extractor stay readable.
10. **A conformance and evaluation harness comes with the interface,** and it evaluates the composite like any other processor: the same metrics on the fusion against each member, so a fusion rule is kept only if it beats its members on the purpose it serves. The same set of PDFs, run through any processor and compared per purpose (blocks by kind, headings, tables with cells, reading order on two columns, locator round-trip, retrieval recall, time, memory). A processor is registered as "recommended" for a purpose only with a recorded result.

## Options considered

### Option A — Pick one engine and replace GROBID with it
- **Pros:** one dependency, one output.
- **Cons:** no engine covers text speed, sections, tables, formulas and references; the answer changes with each release.
- **Rejected because:** the measured results differ by purpose (pdf_oxide fast but poor sections, Docling strong structure but slow, references only from GROBID or a resolver).

### Option B — A native fixed pipeline plus a separate plugin mechanism for extras
- **Pros:** the default path is simple.
- **Cons:** two interfaces, two kinds of output, bundled code that cannot be replaced.
- **Rejected because:** the maintainer asked for one interface so that bundled and installed processors are interchangeable.

### Option C — All processors are plugins behind one interface, with a composite that fuses them (selected)
- **Pros:** replaceable parts; the best processor per purpose; a vision model or an API is one more plugin; the app can ship small.
- **Cons:** a manifest, a loader, a fusion rule per purpose and an alignment step to design and maintain; several engines to keep current; fusion can hide a member's error behind agreement, so each element keeps its provenance.
- **Rejected because:** not rejected.

## Consequences

### Positive
Retrieval stays small and fast while fidelity is added where wanted. Engines can be swapped or added without touching the library or the reader. Every derivation is auditable.

### Negative
More surface to design before anything new ships. Capability routing and region merging are new rules to get right. Each engine added is a maintenance and licence commitment.

### Neutral
Which engines become bundled or recommended follows measurement and licence reading, and will change.

## Open questions

- Manifest format: reuse the viewer manifest of ADR-0013 decision 11, or a Pi package; and the transport for local processors (standard input/output JSON or loopback HTTP).
- The Settings → Tools rows for processors and the routing choice need a mockup from the maintainer before any UI is built.
- Licences to read first-hand: Marker (code and weights), MinerU (additional terms), Docling's formula model, GROBID's `pdfalto` (GPL) if ever bundled.
- pdf_oxide is young (0.3.x, one maintainer): the bundled tier needs a conformance run before it is the default.
- Alignment between members that do not share regions (a markdown-only reader): how much text matching is acceptable before an element is marked unaligned.
- **References and citation contexts, measured (2026-10-28, 24 PDFs of the `test` library, GROBID as an imperfect yardstick, author-year code tuned on the same papers so those figures are optimistic):** from `pdfjs-dist` text alone, without GROBID, the reference list is recovered within 10% of GROBID's length on 22 of 23 papers (84% of GROBID's references matched by DOI or title); numeric in-text citations are recovered with the same target and sentence in 93% of cases (16 papers), author-year in 71% (5 papers), superscript numerals in 0% (1 paper: not recoverable from plain text); about 5% of Node contexts are mislinked (upper bound). Resolving entries to DOIs through Crossref accepted 63% of entries and agreed with GROBID's DOI in 85% of the 232 that have one (only 45% of GROBID references carry a DOI). **'A cites B' inside the library does not need Crossref:** matching the Node-extracted entries against the library's own DOIs and titles found the same 5 edges as GROBID, offline. Consequence for the bundled reader: reference lists, in-library links and numeric-style contexts are served by the Node path; author-year contexts are partly served, superscript ones and DOI resolution of every reference need a plugin (GROBID or another) or the publisher XML (which carried a DOI on only 50% of its references). The test library is almost citation-free (5 edges among 40 sources; 918 of 923 references point outside it), so linking quality could not be measured there; bibliographic coupling (library papers that cite the same outside works) was measured afterwards (27 papers, 351 pairs, no network): 115 pairs share at least 1 cited work, 25 at least 2, 7 at least 3, none more than 4; 24 of 27 papers have a partner at 1 or more and 15 of 27 at 2 or more, and 24 of the 25 pairs with 2 or more shared works have no direct citation between them. But most of it is hub works: the pair count at 2 or more (25) equals what a random reshuffle of who cites the multiply-cited works gives (29.7 expected), two works carry much of it (the IEA 15 MW reference report, cited by 11 papers, and the platform report, by 9), and without them only 8 of 27 papers keep a partner at 2 or more. Against a title+abstract similarity baseline coupled pairs score somewhat above uncoupled ones (AUC 0.63, p=0.017): a plausibility check, not a validation. One narrow library; the two routes (GROBID references against Node entries resolved through Crossref) agree little on which pairs are coupled (Jaccard 0.17), because DOI coverage is low. Consequence: raw coupling is a weak link signal here; weight shared works by how rarely they are cited (as TF-IDF does) before using it, and treat it as a hint to read, not as a relation.

## Reconsideration triggers

- A processor appears that covers layout, tables, formulas and references in one small install: reopen Option A.
- The evaluation harness shows no purpose where a second processor beats the bundled one: collapse the tiers.

## Compliance

Keeps ADR-0004 (local first, provenance on every derivation, no implicit network or plugins), ADR-0006 (geometry on every block), ADR-0007 (one derived index, truth stays in the records) and ADR-0013 (plugins in the app's own folder, manifest-registered).

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** Provider plugins were listed as waiting by ADR-0066 and are now built before the release.

**Changes to the decision, to build:**
1. The routing table is data, as decision 6 says, and each route names the measurement that justifies it (processor, version, set, date). Today it is written in code.
2. What a processor drops is counted and shown: a figure with no caption nearby is reported as "N regions not classified", never lost in silence.
3. Decision 6's fusion of several processors is replaced by what was measured and built: one processor per purpose.
4. Checked (2026-12-10): `@llamaindex/liteparse` 2.17.0 is a dependency of `packages/harness`, with a prebuilt native addon per platform, and is a member of the `lowfi` reader. ADR-0066 settlement 9 forbids system tools (no Poppler), which a bundled addon is not, so there is no conflict. **Decided (2026-12-10):** it stays, as an optional member: the reader must give its answer, marked `degraded`, on a platform where the addon does not load (the measurement already has that case), and a test loads the reader with the addon missing. Its licence is named in ADR-0069 before the release.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Given up: processors from outside (2026-12-30)

Decisions 1, 3 and 8 describe processors that a person installs, each with a manifest and a process of its own. The readers of the application are modules behind one interface, and the composite reader of decision 6 is built with them. What was measured says why the rest is not needed: it reads a page nearly as well as GROBID and Docling (87 and 88 % of the paragraphs whole, against 86 %), and nothing is installed. A door for programs of others, which read unpublished papers, costs a border that must be kept and gives nothing today. It is looked at again when a processor is clearly better at something that people need.

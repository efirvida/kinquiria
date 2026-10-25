# M2 real BibTeX case — the owner's PhD bibliography

The first real input for `packages/library` ingestion. M2a had only synthetic fixtures before this case. The file is the owner's `referencias.bib`, downloaded with the owner's authorization. It is pinned to commit `2c0f0a3` and sha256 `1b1c1044…3c1f`, and kept in gitignored `private/`.

The expectations were frozen in `expectations.json` (commit "docs(m2-bib): freeze expectations…") before the importer ran. Re-run with `node run_case.mjs`; it writes `results.json`, which is deterministic apart from `observed.cost`.

## Result: **fail** (2/6 pass, E2 only on a reduced scenario)

| Criterion | Outcome | Key number |
| --- | --- | --- |
| E1 every entry accounted | **fail** | The documented path (`ingest` → `admitImport`) rejects the **whole** 283-entry import: one entry (`2018451`) has no title. The reason names a file path, not the input key. |
| E2 DOI-unique sources | pass (scenario B) | 237 sources, 199 distinct DOIs, 0 duplicates |
| E3 no silent merge | **fail** (B) | `Loth2017` and `Loth20171` were merged on a shared proceedings ISBN with no recorded decision. The two generic-title pairs were correctly kept apart. |
| E4 idempotent re-import | **fail** (B) | +0 sources, authorships and edges, but **+44 duplicated pending records**. A same-id replay is a no-op. |
| E5 citekeys kept | **fail** | `2018451` is lost. In B, 282/282 keys resolve to exactly one record. |
| E6 cost | pass (recorded) | about 6.5 s import wall time, about 154 MB peak RSS |

Scenario B removes only the entry the adapter flagged. It exists so that E2–E6 could be evaluated at all, and it is not a pass of the documented path.

**Correction to the frozen reference:** the file has **283** entries, not 282. `independent_stats.py` anchors entries at line start and missed `}@book{Pope_2000,` (line 3142). The adapter was right. The frozen file is left unchanged and this note records the correction.

## Library defects found (verified in code)
1. **Admission:** one invalid entry rejects the whole transaction (`resolve.ts` admits new on a DOI alone; `admission.ts` stores `title: ""`; `validateSourceRecord` refuses it). There is no per-entry rejected state.
2. **Identity resolution:**
   - A shared identifier plus an equal *or empty* title reuses a source silently (`resolve.ts:199`). Proceedings ISBNs are shared by different chapters.
   - A reused entry's own data (DOI, URL) is discarded (`admission.ts:440`).
   - Pending entries are never candidates, so outcomes depend on file order and import count, and a re-import duplicates every pending record.
3. **Field fidelity:**
   - LaTeX is never decoded (`Windm{\"u}hlen` is stored literally).
   - `parsePersonName` is brace-unaware (`{Anderson, Jr}, John D.`; corporate authors are split).
   - A literal `others` becomes an author.
   - Every work becomes `workKind: "article"`, including 18 books, 75 `conference` entries and theses.
   - Entry type, container, volume, pages and publisher are dropped.

## Limits
The runner was written by an agent and scored by the same run. Field fidelity is observed, not scored. `results.json` lists per-entry outcomes and contains bibliographic metadata from the owner's file. The repository is private.

# Binding keyword labels into a concept (ADR-0011, the approval path)
Objective: the only way an acronym and its expansion ("FEM", "finite element method") become one concept is an explicit, attributed binding, and a person makes it.
Branch: `feat/library-concept-binding`.

## Specs
- Library: new record kind `concept` (`library/concepts/N-nnnn.json`), loaded by the catalog (`CatalogState.concepts`; the snapshot includes them only when there are any, so existing snapshots do not change). `bindConcept({root, preferredLabel, labelIds, approvedBy, actor, ts})`: at least two existing labels, a non-empty `approvedBy`, a label belongs to at most one concept (a clash is refused, so concepts never merge silently), the same binding twice is a replay. Goes through `finalize`, so it is one recoverable transaction. After it, `findKeywordLabels(..., {expansion: "concepts", concepts})` finds FEM from "finite element method" (tested).
- Harness: `bindKeywordConcept` asks a person (dialog lists the labels and the concept; declined writes nothing; no interactive session refuses), records `approvedBy: "human:confirmed-in-session"`. Tool `library_bind_concept`, manifest `lit.concepts`.
- Test hygiene: two registry tests compared exact capability lists, which broke whenever one was added; they now check that the expected ones are present.

## Not done
Undoing a binding; proposing bindings from a controlled vocabulary or a model (ADR-0011 decision 1b, 4); author merges (proposals exist; recording a decision is not implemented). `approvedBy` is a recorded claim: Pi does not say who answered the dialog.

## Log
- **RED**: `Module './index.js' has no exported member 'bindConcept'` and `Property 'concepts' does not exist on type 'CatalogState'`.
- **GREEN**, container: library 300/300, harness 130/130; lint 4 warnings and 2 infos (whole repo, checked before committing).

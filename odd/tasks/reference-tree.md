# Reference and citation tree (ADR-0011 decision 10)
Objective: walk stored citation edges outward from a source, in either direction, bounded and deterministic.
Branch: `feat/library-reference-tree`.

## Specs
- **S1** `referenceTree(graph, sourceId, {direction, maxDepth=2, maxNodes=500})` over `{edges, versions}`. `references` follows citing version to cited source; `citations` the reverse. Breadth first; each source once at its shallowest depth; the root is never its own descendant; order independent of input order.
- **S2** The result names `expandable` (sources at the depth limit with unfollowed edges, the frontier a bounded discovery run continues from) and `truncated: {byDepth, byNodes}`.
- A view, not a record: nothing is stored. It counts only resolved edges; unresolved mentions and pending references are not in it, so a tree is not a complete bibliography.

## Not done
Reading the graph from a library directory (use `loadCatalogState`), exposure as a Pi tool and manifest, expansion beyond stored edges (ADR-0010 decision 8, needs network).

## Log
- **RED**, container, with the module and its export removed: `src/reference-tree.test.ts(6,3): error TS2305: Module './index.js' has no exported member 'referenceTree'` (deviation: observed by removing a finished implementation).
- **GREEN**, container: library 257/257 (243 + 7 retrieval + 7 here); see PR for the rest.

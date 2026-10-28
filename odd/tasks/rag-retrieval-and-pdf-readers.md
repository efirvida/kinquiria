# RAG retrieval and PDF readers
Implement the project library's retrieval (RAG) from measurements on the app's own library, and start replacing the binary PDF dependencies with Node readers behind one processor interface.
Branch: `feat/literature-completion` (same branch as the literature work; separate feature document); delivery: auto-chain / feature-branch-chain, local work-unit commits only, no push or PR in these units; checks: package tests, tsc, real-agent live runs, measurement reports with limits first.

## Specs
S1. "que se necesita para implementar el RAG?"
S2. "ok cuando termines los diagnosticos que estas haciendo, implementa el RAG completo, con sus pruebas, tanto euristicas como con agente. utiliza la DB que mejor de resultado segun tus mediciones, y actualiza los ADR e issues con las desiciones y las justificaciones"
S3. "el flujo real es que la aplicacion meta en el rag la biblioteca del proyecto ... si estos pdfs deben ser procesados segun el camino de procesamiento que definimos con todos los pipelines de extraccion, pero desde la biblioteca que ya se esta usando en la aplicacion" (measure on the app's `test` library, not on loose PDFs)
S4. "creo que el RAG no necesita saber de tablas o ecuaciones o graficos solo de su contexto ... cuando fuera necesario un modelo con vision podria ir y extraerlos" (text with page and region; heavy extraction is on demand)
S5. "vamos a usar directamente los de nodejs, para dejar de depender de los binarios" / "no puedo cargar la aplicacion de escritorio con una imagen de docker. La opcion de python no me parece descabellada" (no Java or Docker for the user; Python allowed as a managed environment)
S6. "creo que todos deberian ser plugins para respetar una misma interfaz ... algunos plugins como el de pdf_oxide ya se distribuye nativamente, otros se instalan a demanda ... usar lo mejor de cada una de ellas para un proposito especifico" and "un plugin con todos, usarlos todos sobre el mismo articulo y devolver una sola respuesta ... solo para el parser de baja fidelidad"
S7. "me interesan las dos cosas" (A cites B by DOI, and the context of each citation, to improve the connection between articles)
S8. "continua con tus recomendaciones"

## Tasks
T1 | S3,S6 | worker | done: PDF processor evaluation harness `experiments/pdf-eval` (9 adapters, leave-one-out, tuned and router variants, held-out halves); 28 tests | commit: pending (experiments).
T2 | S2,S3 | worker | done: retrieval database and embedding measurements `experiments/rag-eval` (lexical, e5 vectors, sqlite-vec, LanceDB, BLOB scan; translated queries, no-evidence signals, hybrid weights); 13 tests | commit: pending (experiments).
T3 | S2 | worker + parent | done: ADR-0018 decisions 8-11 (one SQLite file, optional vectors, several formulations, calibrated no-evidence), ADR-0007/0025/0026/0029 updates, ADR-0032 (processors as plugins) | commit: pending (docs).
T4 | S2 | worker | done: persisted retrieval index, chunker, vectors (blob scan and optional sqlite-vec), embedding port, retrieval over the index, text extractor registry by id; library 589 pass | commit: pending (library).
T5 | S2 | worker + parent | done: retrieval service, tools with `queries`, grounding rule and project brief as messages, GROBID provider port, `pdfjs-text@1`, embedding provider and provisioning script; harness 479 pass | commit: pending (harness).
T6 | S2 | worker | done: real-agent tests (`tests/live/retrieval-agent.mjs`), cold calls to library_retrieve 0/24 -> 24/24 after activation by default and the rule as a message | commit: pending (experiments and live scripts).
T7 | S7 | worker | done: references and citation contexts without GROBID, bibliographic coupling `experiments/ref-eval`; 39 tests | commit: pending (experiments).

## Log
L1. Dependencies committed first as 56a4fe6 (77 insertions across 4 files, lockfile included): sqlite-vec optional in the library, pdfjs-dist in the harness, `@napi-rs/canvas` ignored. Mechanical; no behaviour.
L2. Existing uncommitted changes of the bibliometrics work (workbench-app views, library dashboard tests, UI specs and fixtures, mockups, site-gate, server fulltext files, `odd/tasks/literature-completion.md`, ADR-0031 on bibliometrics) belong to another unit and are excluded from these commits. Commits use explicit path lists, never `git add -A`.
L3. Size: the remaining units exceed the 400-line heuristic (new library and harness modules with their tests, measurement harnesses and generated reports). Each is one coherent unit (tests and docs travel with the code); a delivery chain should split them as: docs, library, harness, workbench-server, measurement. Slice boundaries are recorded per commit below.

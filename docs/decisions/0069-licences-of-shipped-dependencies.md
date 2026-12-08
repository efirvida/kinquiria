# ADR-0069 — Licences of the dependencies the application ships

**Date:** 2026-12-08
**Status:** Accepted for the first version (checked by the orchestrator against `pnpm licenses list --prod`, the packages' own LICENSE files and the upstream repositories)
**Related:** [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md) (Jspreadsheet CE), [ADR-0066](0066-first-version-scope.md) (T6.1), `tests/ui` mockup rules

## Context

The first release ships third-party code. Before tagging 0.1.0 the licences of the production dependencies were listed, and the ones that need a decision or a note were looked at one by one.

## Decision

1. **Permissive licences are accepted without further record:** MIT (213 packages), Apache-2.0 (47), ISC (18), BSD-3-Clause (15), BlueOak-1.0.0, 0BSD, Unlicense, and the dual licences `MIT OR Apache`, `MIT OR CC0-1.0`. The named libraries of the first version are all of these: Monaco 0.58.0 (MIT), pdf.js `pdfjs-dist` 6.4.299 (Apache-2.0), `@llamaindex/liteparse` 2.17.0 (Apache-2.0), `franc-min` 6.2.0 (MIT), `@huggingface/transformers` 4.3.1 (Apache-2.0), `onnxruntime-node`/`-web` (MIT), `jspreadsheet-ce` 5.0.4 and `jsuites` 5.13.5 (MIT; the package carries a LICENSE file, and the upstream repository `jspreadsheet/ce` is MIT), `sharp` 0.35.5 (Apache-2.0), `sqlite-vec` (MIT OR Apache).
2. **Dual licences with a permissive choice** (`dompurify` MPL-2.0 OR Apache-2.0; `node-forge` BSD-3-Clause OR GPL-2.0): we take the permissive one (Apache-2.0 and BSD-3-Clause).
3. **`@img/sharp-libvips-linux-x64` is LGPL-3.0-or-later** (libvips and its dependencies, shipped as a prebuilt shared library that `sharp` loads). It is dynamically linked and unmodified, which LGPL-3.0 allows. The packaged application must keep the notice and the library replaceable (do not statically bundle it into a single binary); the licence text goes in the application's third-party notices (T6.4).
4. **Ten packages publish no licence at all** (no `license` field, no LICENSE file): `@jspreadsheet/formula` 2.0.2 and the `@lemonadejs/*` components (calendar, color, contextmenu, dropdown, modal, rating, switch, tabs, topmenu), which `jspreadsheet-ce` and `jsuites` pull in. Their umbrella repositories are MIT (`jspreadsheet/ce`, `lemonadejs/lemonadejs`), but a package without a licence grants nothing by itself. **Decision for the first version: ship them, on the basis of the MIT umbrella, and record the gap as a risk.** Before the public release, T6.4 sends the owner a short note to ask the upstream project to add the licence to each package (an issue on `jspreadsheet/ce`), and the third-party notices say "MIT, per the upstream repository". If upstream refuses or says otherwise, the CSV table editor (ADR-0060) is the part to replace.
5. **Python and R packages** installed by the environments feature (ADR-0061) are the person's own and are not shipped.

## Consequences

- Nothing blocks 0.1.0. One open item for the owner: the upstream licence request in decision 4.
- A licence check is cheap to repeat: `pnpm licenses list --prod --json`; a new `Unknown` or a copyleft entry (GPL, AGPL, LGPL other than libvips) in that list needs a line here before it is merged.

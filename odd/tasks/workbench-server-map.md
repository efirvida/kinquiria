# T9a: workbench-server methods for the Map view (ADR-0013 decisions 4, 8 and 20)

Work in `/home/efirvida/Desktop/dev/gs-wt/map` (branch `feat/workbench-map`). Add **only** server methods, in the style of the existing ones (`methods.ts`, `manuscript.ts`, `files.ts`, `errors.ts` with structured `data`, `test-support.ts` and `contract.test.ts` in `packages/workbench-server/src`). The mockup to serve is `docs/design/mockups/map.html`, with `map-canvas.js`; read it for the data the view needs.

**Maps are JSON Canvas 1.0 files** (`*.canvas`). The spec is public at jsoncanvas.org. Write a strict validator in this package, with no dependency, covering:

- **nodes:** `text`, `file`, `link` and `group`, each with `id`, `x`, `y`, `width` and `height`, plus the optional `color`;
- **edges:** `id`, `fromNode`, `toNode`, and the optional sides, ends, colour and label.

Unknown extra keys are preserved, not dropped, because the file must survive the app (D7).

## Methods (declared once in `methods.ts`, validated both ways)

- **`map.list`** → `{ path; nodes; edges; revision }[]` for every `*.canvas` file in the project, found with the existing confined walk.
- **`map.read` `{ path }`** → `{ canvas; revision; embeds }`, where `embeds` resolves each `file` node:
  - a Markdown note gives `{ kind: "note"; title; excerpt; anchor? }`. The title is the first heading or the file name, and the excerpt is about 200 characters. `anchor` comes from the YAML front matter `anchor` field, if any (decision 8);
  - an image gives `{ kind: "image" }`;
  - a missing file gives `{ kind: "missing" }`, shown, never dropped;
  - a `.tex` file or a PDF gives `{ kind: "file"; mediaType }`.

  Text nodes that contain wikilinks such as `[[C-004]]` or `[[ref:okonkwo2019]]` list them in `links`, each marked `resolved: boolean`. A library reference counts as resolved when the qualified reference exists; for the ledger, use the existing lookup if one is cheap, otherwise mark it `unchecked`. Say which in `## Observed`.
- **`map.save` `{ path; canvas; baseRevision }`** → `{ revision }`.
  - It validates first. An invalid canvas gives `invalid_params`, with the first problem in the message.
  - A conflict gives `conflict` with `data.revision`.
  - The write is atomic. It is a person's edit.
- **`map.create` `{ path }`** creates an empty canvas, and refuses an existing file.
- **Event `map.changed` `{ path; revision }`**, sent on save and on outside edits seen by the existing watcher.
- **Agent proposals for map nodes are not built here.** List them as open in `## Observed`.

## Fixture

Extend `createFixtureProject` with `maps/fatigue.canvas`. It holds:

- a text node with a resolved wikilink to a fixture library reference;
- a file node pointing to a note `notes/reading-okonkwo.md`, which has front matter, an `anchor` and a heading;
- a file node pointing to a missing note;
- a group;
- three edges, one of them labelled.

## Tests (node:test, RED then GREEN)

- The validator: every node and edge kind, the error cases, and that unknown keys are preserved through a round trip.
- Each method, including the embeds and wikilink resolution.
- Save: conflict, invalid canvas and atomic write. `create` refuses an existing file.
- Extend `contract.test.ts`.

## Allowed edit surfaces

packages/workbench-server/src/map.ts
packages/workbench-server/src/map.test.ts
packages/workbench-server/src/json-canvas.ts
packages/workbench-server/src/json-canvas.test.ts
packages/workbench-server/src/fixture.ts
packages/workbench-server/src/methods.ts
packages/workbench-server/src/server.ts
packages/workbench-server/src/contract.test.ts
packages/workbench-server/src/index.ts
odd/tasks/workbench-server-map.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/map`:

- `node_modules/.bin/tsc --build`;
- `node --test dist/*.test.js` in `packages/workbench-server`, with 121 or more passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network, models or credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- **RED:** `json-canvas.test.ts` and then `map.test.ts` plus the extended `contract.test.ts` were written first. `tsc --build` failed on them: `Cannot find module './json-canvas.js'`, then `'"map.list"' is not assignable to type …`.
- **GREEN:** `tsc --build` is clean. `node --test dist/*.test.js` in `packages/workbench-server` gives 169 pass, 0 fail. The baseline was 121; the new files add 31 (`json-canvas.test.ts`) and 17 (`map.test.ts`), and the contract test grew in place. `biome check .` gives 0 errors, 4 warnings, 2 infos, as before.
- **Validator** (`json-canvas.ts`, no dependency). It is written from memory of JSON Canvas 1.0, with no network, so these points are **uncertain** and worth checking against jsoncanvas.org:
  - `x`, `y`, `width` and `height` must be integers.
  - A colour is a preset `"1"`–`"6"` or `#RRGGBB`. The 3-digit form is refused.
  - A `file` node's `subpath` must start with `#`.
  - `backgroundStyle` is one of `cover`, `ratio`, `repeat`. Sides are `top`, `right`, `bottom`, `left`. Ends are `none` and `arrow`.
  - It also refuses duplicate node ids, duplicate edge ids, and an edge to a node that does not exist. The spec does not clearly say these must be refused.
  - Unknown keys are accepted at every level and written back as given; a round-trip test covers them.
  - A file is stored tab-indented with one final newline, like Obsidian.
- **Wikilinks:**
  - `[[ref:<library>:<source>]]` is resolved through the existing `library.source` lookup, wrapped in `sourceExists` in `server.ts`. `library-service.ts` is not in the allowed surfaces, so it is untouched.
  - The example `[[ref:okonkwo2019]]` is not a qualified reference. It parses as unresolved, not as an error.
  - `[[C-004]]` and other targets are **`unchecked`**: the server has no ledger lookup. They carry `resolved: false, unchecked: true`; the `unchecked` flag is an addition to the spec's shape.
  - Aliases (`|…`) and headings (`#…`) are cut from the target. Repeats are listed once.
  - Links are keyed by node id, and only text nodes that contain a wikilink get an entry.
- **Shapes, where the spec was loose:**
  - `map.list` returns a bare array, as the spec says. Other list methods return an object, so this is the odd one out.
  - A canvas that does not parse or validate is still listed, with `nodes: 0, edges: 0` and an optional `problem`, not dropped. `problem` is an addition to the spec's shape.
  - `map.read` of such a file gives `rejected` with the first problem.
  - `embeds` is keyed by node id.
  - `map.create` returns `{ revision }` and also sends `map.changed`. It makes missing parent folders, and an existing file gives `rejected` with "already exists".
  - An embed whose file is outside the project, a symlink, a folder or absent is `missing`. A `file` node with `subpath` is resolved by file alone.
  - Other file types give `{ kind: "file", mediaType: "application/octet-stream" }`.
  - The excerpt is about 200 characters, with a trailing `…` when cut. It takes the body after the front matter with headings removed.
  - `anchor` is read from a one-line `anchor:` in front matter at the top of the note only.
- **Events:** `map.changed` is sent on save, create and outside edits seen by the watcher, and a save is not announced twice. The change is in `server.ts`, next to the manuscript one.
- **Fixture:** `maps/fatigue.canvas` has nodes `area` (group), `claimText`, `note1` and `gone`, plus three edges, one labelled. `notes/reading-okonkwo.md` is also added. `FixtureProject.map` is new. The text node links `[[ref:thesis:S-0001]]` (resolved) and `[[C-004]]` (unchecked).
- **Open:**
  - **Agent proposals for map nodes are not built.** There is no `map.proposals` or `map.decide`, and the harness `proposals/` store has no map target type.
  - **The ledger lookup for claim wikilinks** is not built.
  - **Bare-key refs** like `[[ref:okonkwo2019]]` are not resolved, because the library has no lookup by BibTeX key.
  - **Map files in the Files view** are not checked.
  - **Nothing was run live.** There was no real Obsidian round trip.

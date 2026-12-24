# Project rules for every agent and every worker

These rules are mandatory. They override any default, any task text and any convenience.

## 1. The mockups are the specification of the UI

`docs/design/mockups/` is the specification of every screen, in **function** and in **look**. Work that
builds or changes UI is not done until it matches its mockup.

- Before writing UI code, open the mockup of that screen (HTML, its CSS and its scripts) and list every
  region, control, label, state, key binding and menu it has. Build every one of them, with the mockup's
  markup, class names, copy and icons.
- **Nothing dead on screen** (ADR-0075, owner 2026-12-23). An element whose function is not built is not drawn
  in the app; `tests/ui/parity-allowlist.json` names it with the unit that will build it, so it is not forgotten.
  An element that is built and cannot work now (no network, no model, read-only) is drawn unavailable, with the
  reason in words (`ui/Unavailable.tsx`).
- **Nothing is invented.** No extra region, control, copy or behaviour that the mockup does not have. If
  the app needs something the mockup lacks, stop and ask the owner for a mockup page; do not improvise.
- **No deliberate differences.** "Differs on purpose", "simplified", "accessible alternative", "dialog
  instead of inline" are not acceptable unless an ADR in `docs/decisions/` says so, naming the element.
  Where a mockup and an ADR disagree, ask the owner. Never decide it yourself.
- A mockup file is never edited to make the app pass. Mockups change only when the owner asks.
- Product copy takes the mockup's text. The only sanctioned deviation is the product name, which comes from
  `packages/workbench-app/src/renderer/product.ts`.

## 2. Done means verified against the mockup, in both themes

A UI task is finished only when all of these hold, with evidence in the report:

1. `pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts` passes for the screen
   (the structural parity gate: every landmark, role and accessible name of the mockup exists in the app,
   and every difference is listed in `tests/ui/parity-allowlist.json` with the ADR that justifies it).
2. Side-by-side screenshots of the app and of the mockup, light and dark, were taken and **looked at**, and
   the report lists every visible difference that remains. An empty list must be true.
3. The orchestrator (not the worker) reviews those screenshots before the work is committed.

## 3. Handing UI work to a worker

The task text must name the mockup files, require rules 1 and 2 above, and forbid "deliberate differences".
A worker that finds the mockup impossible to follow returns `interaction_required`; it does not improvise.

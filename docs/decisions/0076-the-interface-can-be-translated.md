# ADR-0076 — The interface can be translated

**Date:** 2026-12-23
**Status:** Accepted in intent (maintainer, 2026-12-23: *"tambien necesitariamos internacionalizacion de la UI"*). The decisions below are the agent's, to review.
**Implementation:** the interface is in English and Spanish (`packages/workbench-app/src/renderer/i18n/`, `pnpm --filter @kinquiria/workbench-app i18n:extract` and `i18n:check`). The sentences that the server writes are translated too (`i18n/server-sentences.ts`).
**Related:** [ADR-0065](0065-appearance-editor-colour-schemes-and-text-size.md), [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) (the language of the manuscript, a different thing), [ADR-0069](0069-licences-of-shipped-dependencies.md)

## Context

No record covers the language of the interface. All its text is English and written inside about 150 files: at least 1,400 texts by a rough count, and about 200 more sentences in the server. Some dates and numbers are fixed to English and others follow the system.

## Decision

1. **English and Spanish first.** English is the source. Another language is one more file, with no change of code.
2. **The person chooses in *Settings > Appearance > Language*:** the system's language, English or Español. It applies at once, to all projects. A system language we do not have shows English.
3. **Text stays readable in the code.** The English sentence is the key, so a screen can be read and tests can keep finding controls by their English name.
4. **Lingui** (6.13, MIT). It extracts the sentences to `.po` files and knows plurals. Tried on 2026-12-23 outside the repository, with our React and Vite versions: one page in English, Spanish and a made-up language, built without Babel, under a policy like ours (`script-src 'self'`), with no `eval` in what was built. Files the unit tests load without Vite use its `runtime-macro`, which its authors still call experimental; there English has to be activated first, in one shared module.
5. **The server sends a code and its data; the interface writes the sentence.** Errors already carry a code. Text with no code yet is shown in English.
6. **Dates, numbers and lists follow the language chosen,** through `Intl`.
7. **Not translated:** what the person or a source wrote, file and format names, code, provider names, key names, and what is stored. A record never depends on the language of the screen.
8. **The agent answers in the language of the person's message,** not in the interface's. What the application writes around it is translated.
9. **A missing sentence shows in English and fails the check of its language.** A sentence written directly in a screen fails the lint.
10. **Layouts must allow longer text.** The tests run the main screens in a made-up language with longer words, so that nothing is cut.

## Order

The simplification changes most of the text, so translation goes with it: each screen is extracted when it is rebuilt. The shell is first. Spanish is drafted with a model and reviewed by the maintainer.

## Alternatives

- **react-i18next.** Good and well known, but it uses its own message format by default.
- **FormatJS.** Close to Lingui. It is the second choice.
- **Our own function.** Rejected: plurals, extraction and checks would be ours to maintain.

## Consequences

- *Positive:* a researcher works in their own language, and the wording is reviewed in one place.
- *Negative:* every new sentence has to be translated before a release, and the server needs codes where it now sends sentences.
- **Open:** right-to-left languages are not promised.

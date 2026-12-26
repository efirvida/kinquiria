# @kinquiria/writing

Manuscripts that follow the research record. A value, a citation or a figure in the text is a placeholder
that is resolved from an admitted revision of the ledger, so the text cannot quote a number the record does
not hold.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/writing.ts` | `renderManuscript`: resolves `{{value:...}}`, `{{cite:...}}` and the other placeholders from a snapshot of the ledger; `proposeUpdates` lists what changed since the text was rendered. |
| `src/bib.ts` | `generateBib`, `generateKeyedBib` and `checkBib`: a `.bib` file from the library's records, and a check of an existing one. |
| `src/build.ts` | `buildManuscript`: renders a template into an output folder with its bibliography. `pandocArgs` describes the Pandoc command; the build itself does not run Pandoc. |
| `src/references.ts` | Looks for results of runs copied into a text by hand. |
| `src/schema.ts` | The schema of a manuscript's front matter. |
| `src/submission/` | The checks before submitting: numbers against the record, probabilities, the journal's requirements, findings. |
| `src/voice.ts` | `measureVoice`: counts of a text's manner (sentence length, first person, passive, caution). |

## Entry point

`@kinquiria/writing` (`src/index.ts`).

## Tests

```sh
pnpm --filter @kinquiria/writing test
```

## Read next

- [ARCHITECTURE.md](../../ARCHITECTURE.md)
- [`@kinquiria/cli`](../cli/README.md), which exposes `build` on the command line

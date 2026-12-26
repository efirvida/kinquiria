# @kinquiria/library

Libraries of bibliographic records: how a record enters, how duplicates are recognised, where full texts are
kept, how the texts are searched, and the vocabulary that organises them.

## Main modules

| Area | Modules | What they do |
| --- | --- | --- |
| Libraries | `src/libraries.ts`, `src/catalog.ts` | A library folder and its manifest; the registry of libraries; resolving an id across the libraries a project uses. |
| Records | `src/records.ts`, `src/record-commit.ts`, `src/record-version.ts` | The record types and writing them safely. |
| Entering | `src/normalize.ts`, `src/resolve.ts`, `src/admission.ts`, `src/ingest.ts`, `src/import-inbox.ts`, `src/folder-import.ts` | Normalize, match against what exists, admit or leave pending for a person. |
| Formats | `src/bibtex.ts`, `src/adapters.ts`, `src/provider-adapters.ts`, `src/vosviewer.ts` | Reading BibTeX and each provider's records; export. |
| Identity | `src/merges.ts`, `src/identity-ops.ts`, `src/source-edits.ts`, `src/authors.ts`, `src/versions.ts` | Merging and splitting records, editing them, authors, versions of one work. All can be undone. |
| Full texts | `src/assets.ts`, `src/fulltext.ts`, `src/pdf-structure.ts`, `src/text.ts`, `src/acquisitions.ts` | Files stored by hash, their extracted text and structure. |
| Search | `src/source-query.ts`, `src/retrieval-chunks.ts`, `src/retrieval-index.ts`, `src/retrieval-vectors.ts`, `src/retrieve.ts`, `src/embedding.ts` | Filtering records; passages of full texts indexed in SQLite FTS5, with optional vectors. |
| Vocabulary | `src/keywords.ts`, `src/keyword-candidates.ts`, `src/concepts.ts`, `src/taxonomy.ts`, `src/descriptors.ts` | Keywords, concepts that join them, themes. |
| Analysis | `src/bibliometrics.ts`, `src/networks.ts`, `src/network-groups.ts`, `src/citation-counts.ts`, `src/dashboard.ts` | Counts, co-authorship and citation networks. |
| Integrity | `src/retractions.ts`, `src/exclusions.ts`, `src/doi-matches.ts`, `src/enrichments.ts` | Retractions, exclusions, what the databases said. |
| Reading | `src/annotations.ts` | Highlights on a PDF, stored as notes. |

## Entry points

`@kinquiria/library` (`src/index.ts`); `@kinquiria/library/keywords`, `/network-groups` and `/annotations`
are small modules without Node dependencies that the renderer imports.

## Tests

```sh
pnpm --filter @kinquiria/library test
```

## Read next

- [Files on disk: a library](../../docs/reference/project-layout.md#a-library)
- [Glossary: literature](../../docs/reference/glossary.md#literature)
- [Adding a literature provider](../../docs/guides/adding-a-literature-provider.md)

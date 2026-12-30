# ADR-0115 — What a person made around a reference in another program comes with it

**Date:** 2026-12-30
**Status:** Accepted (2026-12-30; asked by the maintainer; built)
**Related:** [ADR-0010](0010-acquisition-and-enrichment.md); [ADR-0063](0063-a-reference-is-a-typed-anchor-of-the-project-and-a-note-is-made-on-one.md); `docs/design/mockups/library.html` (`#zotero`, `#endnote-ready`), `docs/design/mockups/imports-inbox.html` (`#from-zotero`, `#conflict-notes`)

## Context

The import of Zotero and EndNote brought references, keywords and PDFs. Years of reading stayed behind: the notes, the marks on the PDFs and the collections. A person does not change program for a list of titles.

## Decision

1. **The notes, the marks and the collections are read with the references**, each by a choice that is on. The other program is only read.
2. **They wait with their document** in Documents to review, which says what it comes with. They are given when the document enters a library, and forgotten when it is discarded.
3. **They become what the application already has.** A note is a note on the source; a highlight or an underline is a highlight on its page, or a note when it has a comment; a collection is a theme inside the theme of the one that holds it. Colours go to the nearest of the five there are.
4. **Without its PDF a mark keeps its words.** The marks of a reference go together in one note, with the page of each.
5. **Each comes once.** What the person changes or deletes here is not brought again by a second reading. A note that is new in Zotero is brought, though Zotero does not count it as a change of its reference.
6. **A reference that is already in a library takes what its document brings**, with one press.
7. **A note of no reference** is a free note of the project at once: there is nothing to review about it.
8. **In a group, the name of who wrote it is kept** in the text.

## Consequences

- A drawing by hand, and an area with no comment, stay in Zotero: a note has nowhere to keep them.
- The research notes of EndNote come; its groups do not. How they are written is not documented, and no real library that has them was at hand to check it.
- What waits is in `.kinquiria/imports/brought/`, with the list of what was given.
- It was tried against Zotero 11 itself. That showed that its count of references included the PDFs, which is corrected.

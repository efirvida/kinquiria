# ADR-0106 — The data package of somebody else is opened to read it

**Date:** 2026-12-28
**Status:** Accepted as a starting point. It comes from comparing the application with others, which the maintainer asked for on 2026-12-28; its shape is open to change once people use it.
**Implementation:** built 2026-12-28.
**Extends:** [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md), [ADR-0093](0093-the-package-to-deposit-is-an-ro-crate-folder.md)

## Context

The application writes the data of a study as an RO-Crate package (ADR-0093) and could not open one. Whoever receives a package has to read a long JSON file to know whose it is, what came from what, and whether the files are the ones that were deposited. That is the question of anybody who wants to rest on the data of others.

## Decision

1. **`ro-crate-metadata.json` is a format of its own**, with a viewer in Files. It opens as a page and, by "Open as", as the text it is.
2. **The page says what the package says**: title, authors, date, licence and address, what each result was made with and from, its files and its programs. What it does not say is told as such. With no licence, it says to ask the authors.
3. **Every file is compared with the package** by its size and its SHA-256. The changed and the missing come first. When the package gives no SHA-256, the page says that a change cannot be seen, and does not say that the file is well.
4. **A package is not trusted.** A path that leaves its folder is told and never looked at, a link that leads out of it is not followed, and nothing of the web is fetched. Its texts are drawn as text.
5. **It is read with tolerance.** Versions 1.0 to 1.2 and the packages of workflow programs differ in where they put the authors and the names. What is missing is left out and is not an error. It was tried with 24 public packages.

## What it does not do

- It does not open a .zip: the package is unpacked first, in a folder of the project.
- It does not run the analyses of the package again. They are scripts and notebooks of the project like any other, with the same questions before they run.
- At most 5000 files and as many steps are read, and 8 GB are compared for one answer. A larger file is only looked at by its size.

## Alternatives

- **To import the package as a project.** It would mix what somebody else says with the records of the person, which are signed by who made them.
- **To take the data straight from Zenodo or another repository by its DOI.** Useful, and larger: it can come later on top of this page.

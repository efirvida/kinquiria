# ADR-0093 — The package to deposit is an RO-Crate folder

**Date:** 2026-12-27
**Status:** Accepted. The maintainer approved a package to deposit, with the statements on the data and on the authors, as part of the proposal of 2026-12-26; its shape was decided while it was built and is open to change once it is used.
**Implementation:** built 2026-12-27.
**Extends:** [ADR-0023](0023-pre-submission-readiness.md), [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md), [ADR-0092](0092-the-plan-of-the-study-is-fixed-with-its-date.md)

## Context

Journals and funders ask for the data and the code of a study, and for two texts in the article: where the data are, and what each author did. The project already holds nearly all of it: which analysis made each kept result, which files it read, the exact versions of the environment, the plan. Putting that together by hand is slow, and what is lost is what makes it useful to others: what each file is and what came from what.

## Decision

1. **The package is one folder and its .zip.** It holds the data, the code, the kept results, the environment with its exact versions and the study plan. The manuscript and the other files are offered and stay out by default. Files keep their paths, so the code runs from the folder.
2. **It is described twice.** `README.md` is for people. `ro-crate-metadata.json` is for programs: [RO-Crate 1.1](https://www.researchobject.org/ro-crate/specification/1.1/) with the [Process Run Crate 0.5](https://www.researchobject.org/workflow-run-crate/profiles/process_run_crate/) profile. Each kept result is what an action made, with the script or notebook, the files it read and the program that ran it. That profile rests on version 1.1, so the package does not declare 1.2.
   `README.md` gives the commands that run it again, ready to copy: the ones that made the kept results or, with none, every script and notebook. A notebook needs a program to run it without a screen, and its environment has none, so `run_notebook.py` goes beside the environment when a notebook is in the package. It needs only `ipykernel`, which is there, and writes what comes out in another file (added 2026-12-31).
3. **Only what the records say is written.** An action whose inputs are not known names none.
4. **It says what to look at, and stops nothing.** No description, no licence, a script that reads a file that stays out, results that did not come out the same, a file with a folder of the computer. The person decides.
5. **What may harm somebody waits for the person.** A file with something like a password, and data with e-mail addresses, stay out until the person puts them in. An article of a library never goes in without the person putting it in ([ADR-0112](0112-references-leave-the-library-as-a-file-and-a-shared-work-carries-its-own.md)).
6. **Nothing is sent.** The person deposits the package where they want. The application has no account at any repository.
7. **The two statements are written from what the person said.** The one on the data comes from how they are shared, where they are and the licences. The one on the authors uses the fourteen roles of [CRediT](https://credit.niso.org/). A statement with something missing is not written: the page says what to give. It goes into the manuscript as a suggestion.
8. **The agent reads the package and never changes it** (`deposit_package`). A licence, a role and what is made public are decisions of the person.

What was said is in `.kinquiria/deposit/deposit.json`, with the package made last beside it. Making it again replaces it.

## What each record becomes

| In the project | In the package |
|---|---|
| The project: title, description, licence, people | The root `Dataset`, with its `author` |
| A person and what they did | `Person`, by their ORCID when they have one, and a `Role` with a CRediT term |
| A data file or another file | `File`, with its size and its SHA-256 |
| A script or a notebook | `File` and `SoftwareSourceCode`, with what it needs to run |
| A kept result | `File`, the `result` of the action that made it |
| The run that made a result | `CreateAction`: `instrument` is the script or notebook, `object` the files it read, `endTime` when it was kept, `agent` who kept it |
| The environment | Its two files, with the exact versions, and `run_notebook.py` when there is a notebook |
| A reference that the work uses | `ScholarlyArticle`, the `citation` of the package, and an entry of `references/references.bib` |
| An accepted claim | Its words and its passages, in `references/claims.md` |

**PROV.** The authors of the Workflow Run Crate profiles publish a [mapping of their terms to W3C PROV](https://doi.org/10.5281/zenodo.10368990), so what the package says of its provenance can be read as PROV. A second file in PROV-O would say the same again, and the two could differ. There is none.

## Alternatives

- **Only a .zip with a README.** Enough for people. A repository or a program could not tell a result from its data.
- **BagIt.** It proves that files arrived whole and does not say what they are. The checksums of the files are in the RO-Crate description.
- **To deposit at Zenodo from here.** It needs an account and a key, and a deposit cannot be undone. It can come later on top of the same folder.
- **A container image with everything installed.** Large, and it ages. The environment file with exact versions builds the same programs.

## Consequences

- Looking for passwords and addresses finds patterns. It misses some and marks some that are nothing, so it does not replace reading the data before making them public. Names of people in a table are not found.
- Very large data make a large copy: the package needs its size again on the disk, twice with the .zip. It says so when it does not fit.
- A result made before the application kept what each analysis read has an action with no inputs.

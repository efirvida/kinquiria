# Author name keys and merge proposals (ADR-0011 decisions 5 and 6)
Objective: propose, never perform, merges of author records, with the evidence shown.
Branch: `feat/library-author-proposals`.

## Specs
- **S1** `authorNameKey(name)`: reads `Family, Given` and `Given Family`; folds case, accents and punctuation for comparison only; keeps particles (van, de, von...) in the family; drops generational suffixes (Jr, III); yields family and initials. Empty family when unreadable.
- **S2** `proposeAuthorMerges(authors, authorships)`: a shared ORCID proposes (`basis: "orcid"`); a matching family and first initial proposes only with a shared coauthor (`name+coauthor`); the same name alone proposes nothing; two authors with ORCIDs and none shared are never proposed, even with the same name and a shared coauthor. Deterministic.

## Not done
Looking an author up in ORCID or a provider (network, ADR-0010), provider author ids as a layer, affiliations and ROR, the approval queue and recording a decision, wiring into admission. Name keys are Western-name oriented and wrong for some naming conventions; a proposal is a prompt for a person, not a fact.

## Log
- **RED**, container, with the module and its export removed: `src/authors.test.ts(6,3): error TS2305: Module './index.js' has no exported member 'authorNameKey'` (deviation: observed by removing a finished implementation).
- **A test failed on first GREEN**: `Martin Luther King Jr.` gave an empty family because the suffix was dropped after the family was chosen. Fixed in the code (drop suffixes first); the test was right.
- **GREEN**, container: library 260/260.

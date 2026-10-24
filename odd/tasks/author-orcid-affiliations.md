# ORCID per author and affiliation on the authorship (ADR-0011 decisions 5 to 9)
Objective: the data a person-level and institution-level study will need is recorded as the providers state it, in the right place, without trusting it blindly.
Branch: `feat/library-author-orcid-affiliations`.

## Specs
- `IngestedFields.authorDetails` (aligned with `authors` by index): the OpenAlex adapter reads each authorship's `author.orcid` and `institutions[]` (name, ROR, country); the Crossref adapter reads each author's `ORCID` and `affiliation[].name`. Other adapters are unchanged.
- Admission: an author's ORCID is used only if it normalizes (checksum); an invalid one is ignored and the author kept without it. Authors with the same valid ORCID are one person across works (reuse); the same name with a different ORCID stays two people (tested). The pre-existing single-ORCID rule still applies when a work has exactly one author and no details.
- `AuthorshipRecord.affiliations` (new, optional): `{text, ror?, country?}` with ROR validated as a bare id and country as two capitals. **Affiliation lives on the authorship, never the person**: a move is two affiliations on two authorships (tested), not one rewritten.
- A payload without these details admits exactly as before (tested); 300 earlier library tests still pass.

## Not done
Looking an ORCID up at orcid.org (network; needs a decision about the public API); resolving a free-text affiliation to a ROR id; an institution table; country statistics (bibliometrics, deliberately last). The affiliation is what the provider said on that work; it is not verified.

## Log
- **RED**: `Property 'affiliations' does not exist on type 'AuthorshipRecord'`; 5 of 7 new tests failing.
- A test of mine sorted arrays of arrays and expected the wrong order; fixed in the test.
- **GREEN**: library 307/307; lint 4 warnings and 2 infos (whole repo).

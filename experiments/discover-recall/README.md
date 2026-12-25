# How much of a published review Discover finds (ADR-0021)

Three published systematic reviews, their included studies from [SYNERGY+](https://github.com/asreview/synergy-dataset) (CC0 1.0), and their searches asked through the application's own connectors, up to about 500 records per source and search, no later than the year of `reviews.json`. The searches were frozen before any answer was seen (`FROZEN.sha256`). No model takes part. OpenAlex, Crossref, PubMed, arXiv and Semantic Scholar, without keys, on 2026-12-25.

| Review | Included | Can be matched | OpenAlex in the full text: found / records to read | OpenAlex in title and abstract: found / records to read |
|---|---|---|---|---|
| Wassenaar 2017, bisphenol A and obesity in rodents | 44 | 44 | 35 / 1,083 | 32 / 777 |
| Viguié 2020, adaptation to climate and energy demand | 329 | 295 | 72 / 1,556 | 132 / 1,564 |
| Cozim-Melges 2024, farming practices and biodiversity | 323 | 310 | 142 / 6,732 | 136 / 3,009 |

The other sources are the same answers in both columns (those of the second run), so only OpenAlex differs. In the first run as it was asked, `report-full-text.json`, Semantic Scholar did not answer the search of Wassenaar and answered all ten of Cozim-Melges: 35, 72 and 150 found. In the second it did not answer two of the ten.

OpenAlex alone: 23, 60 and 103 found in the full text; 16, 125 and 121 in title and abstract. **Since then the application looks in title and abstract.** It loses three studies in the first review and six in the third.

Semantic Scholar gives no order of relevance. For Viguié, of its 9,071 records the first 500 had 6 included studies in the order of its ids and 36 in the order of citations (measured apart, the same day). **Since then the application asks for the order of citations**, which favours older, well-known works; the reports are from before.

## The search written by the agent

One review so far, Viguié 2020, one run (2026-12-25, Claude Sonnet 5.6, any year to 2019, 100 works for each source and search, 40 works read by the agent). It was asked "How, and by how much, does adaptation to climate change affect energy demand?" and nothing else.

| | Searches | Found of 295 | Records |
|---|---|---|---|
| Written by hand from the article | 1 | 132 | 1,564 |
| Written by the agent, in two rounds | 7 | 68 | 983 |

- The two are not asked for the same amount: up to about 500 records for each source by hand, 100 for the agent, which is what the screen asks for. Two of its searches had 220 and 397 records in OpenAlex and only 100 were taken.
- The second round, three narrow searches, added three studies: they gave 3 to 9 records in OpenAlex.
- Of the 40 works it read, it called 14 relevant (2 are in the review), 10 unclear (4 are) and 16 not relevant (none is). It left out no study of the review.
- An earlier run found 30 and is not counted: the sources did not answer in time because the preparation of the library was stopping the server.
- One run does not say how much another would change.

What the figures do not say:

- They measure these searches, not the best ones. The string of Viguié has distances between words the application cannot say; that of Wassenaar is in a supplement that was not read and is said by its three components. Cozim-Melges is the string of the article.
- The configuration was chosen on these same three reviews: there is no other set yet to confirm it.
- Reviews also add studies from reference lists (14 of 61 in Wassenaar), which no search can be asked to find.
- The limit is a year, not the day of the search; for Cozim-Melges the article gives no day.
- A study with no DOI, identifier or title in the data set cannot be matched; it is counted apart. A study can still be missed by the matching itself.
- Crossref could not be asked two of the searches: it has no operators, and they need too many separate ones.

The included studies that no source found are listed under `missed` in each report.

```text
node --test match.test.mjs
node freeze.mjs <folder with <review>.csv of SYNERGY+>
node run.mjs <review> <folder for the answers> [everything|title_and_abstract]
node score.mjs <folder with the answers> <report.json>
```

The answers of the sources are not in the repository (abstracts have owners); each report has their hash. OpenAlex without a key allows about a hundred searches a day for one connection.

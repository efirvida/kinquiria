# ADR-0104 — The search is measured with public questions, and a long PDF is read

**Date:** 2026-12-28
**Status:** Accepted as a starting point. It comes from comparing the application with others, which the maintainer asked for on 2026-12-28; its shape is open to change once people use it.
**Implementation:** built 2026-12-28.

## Context

The search in the sources was measured with questions written by us over nine articles. Whoever compares tools cannot trust that, and neither can we: a question written by who knows the text looks like the text.

## Decision

1. **It is measured with LitQA2**, of LAB-Bench (CC BY-SA 4.0): questions that only one article answers, with the sentence that answers each. The articles are the ones PubMed Central gives away, and the search is the one the agent uses. No model writes or judges anything, so the number is of the search alone, and costs nothing to repeat.
2. **Anybody can repeat it** with `workbench-server/scripts/measure-search.mjs`. The numbers are in [the measurements](../reference/measurements.md). The questions are not kept in the repository: their authors ask that they are not published in plain text.
3. **A PDF of up to 200 MB and 3000 pages is read.** The first measurement found that five of the 91 articles had no text, because a file of more than 20 MB was refused; one of more than 100 pages was refused too, and with it every thesis and book. The limits are there for a broken or hostile file. The time a document has grows with its pages.
4. **CORE-Bench is not run.** It measures whether an agent can repeat the code of an article: mostly the model, and not the application. It needs up to 15 GB and paid calls, and [a later study](https://arxiv.org/abs/2606.26158) describes it as saturated.

## Alternatives

- **To let a model answer the questions and count the right ones.** It is what is usually published. It mixes the search with the model, changes with each model and costs money each time.
- **All the articles of the questions.** Half of them are not open: a number that others cannot repeat is worth less.

## Consequences

- The numbers are of a library of 91 articles, mostly of biology and in English. They say nothing of another field, of another language or of a library of thousands.
- A PDF that was attached before and has no text is read when it is attached again.

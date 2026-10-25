# Classification case set: tooling only (#164)

This directory holds the **tooling** for the frozen literature-classification case set of epic #162. It holds **no labels**. `example.cases.json` contains two invented cases that only show the format; nothing may be measured on them.

A person writes the real set, and a second person labels a subset so that annotation ambiguity is measured rather than assumed. Then:

```text
node cases.mjs validate  <file.cases.json>   # every problem, never only the first
node cases.mjs coverage  <file.cases.json>   # missing outcomes per family, absent-theme cases, title/abstract pairs, second references
node cases.mjs split     <file.cases.json> 30  # deterministic held-out split by resolved source id
node cases.mjs freeze    <file.cases.json>   # writes <file>.sha256; a frozen version is never refrozen
node cases.mjs verify    <file.cases.json>
```

Rules the tool enforces:
- each family offers its abstention routes (`unclear`; `none`, `other` and `unclear` for themes; `cannot_tell` for keyword pairs);
- every reference is one of the case's candidates and names its author and date;
- every case notes where a reviewer could reasonably disagree;
- one work (one resolved `sourceId`) never lands on both sides of the split;
- changing a frozen file means a new `version` and a new file.

Tests: `node --test experiments/classification-cases/cases.test.mjs`.

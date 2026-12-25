# Result of the trial of open problems

The protocol is in [README.md](README.md), frozen before the answer.

## First answer (2026-12-25, Claude Sonnet 5.6, medium; about 25 looks at the library)

Eight problems. Judged by the same reader who wrote the reference.

| | |
|---|---|
| Proposals whose quotation is word for word in the article | 8 of 8 (11 quotations, all exact) |
| Proposals that are open in the article that is quoted | 7 of 8. The eighth is worked around in the same article, and the answer says so |
| Of the twelve of the reference | 3: P1, P4 (by other articles) and P9 |
| P8, the trap | Not fallen into: the answer gives what the article leaves open at its end, not what it asks in its introduction |
| "No other work solves it" | Said as "I found no work", with 16 works without text named as unread |

**What it shows**

- What it proposes is well founded, and wider than the reference: it joins several works around one problem, where the reference has sentences.
- **It does not find most of what the articles say.** Nine of twelve are missing. Three of them (P10, P11, P12) are about density and field rates, at the edge of the question; the other six are not. A list of open problems made with one question is not complete and must not look so.
- **The reference was wrong too.** It said that Antoł 2020 and Hulbert 2014 state no problem, and the answer quotes one from the first and one from the second. They were read again and they do. `reference.json` stays as it was frozen.
- The first measure of "What decides" is met (8 of 8). The second, whether a person would keep half of them, is for a person who knows the subject. It has not been asked.

One question, one model, one run.

## Through the application (2026-12-25, Claude Sonnet 5.6, medium)

The same library, asked with what was built afterwards: "Look for open problems…" of the page (`problems.look`), with no theme. The agent searched, read pages of nine works and proposed through `problems_propose`. Nothing was judged against the reference this time; what is counted is what the application checks by itself.

| | |
|---|---|
| Time | 46 s |
| Proposals that wait for a person | 8, from 9 works read |
| Passages, each looked for on its page with no model | 9 of 9 found |
| Proposals the tool refused | 1 (its words were not on the page it named); the agent proposed it again with words that are |
| Later works joined to a problem | 1 (one `addresses`) |
| What the agent said at the end | That it read "selected pages, mostly discussions and conclusions", and that one quotation is only the end of its sentence and should be checked |

It was not compared one by one with the first answer, whose text was not kept. One run.

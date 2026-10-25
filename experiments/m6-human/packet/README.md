# Reading two passages-and-claims sheets against their papers

You are asked to act as an independent reviewer. For each of two published papers
you get a sheet with a few short items. Each item has a **claim** someone wrote about
the paper, a **scope**, and a **pointer** to a page and a short passage. You decide,
from the paper itself, how the passage relates to the claim, and whether the claim is
worded faithfully to the paper.

No special software is needed: a PDF reader, a text editor, and the two sheets.

## What you have

| Path | What it is |
| --- | --- |
| `case-1/blind-sheet.md` | The items for the first paper |
| `case-1/responses.template.json` | Where you write your answers for case 1 |
| `case-1/paper.pdf` | The first paper |
| `case-2/blind-sheet.md` | The items for the second paper |
| `case-2/responses.template.json` | Where you write your answers for case 2 |
| `case-2/paper.pdf` | The second paper |

Use the PDF copy in each case folder. Where a sheet mentions a file name, a folder or a
key that you do not have, ignore it: you are not meant to have it, and nothing is
missing. A hash printed in a sheet is only a seal on someone's answers; it needs
nothing from you.

## What to do, per case (about 30–45 minutes each, estimated, not measured)

1. Read the sheet's question once.
2. For each item (R1, R2, ...), open the PDF at the stated page. The page is the PDF
   page number, not the number printed on the journal page. The passage is only a
   pointer: read around it, and anywhere else in the paper you need.
3. Judge **under the claim's stated scope**. Choose one relation:
   - `supports`: the paper backs the claim under that scope;
   - `refutes`: the paper contradicts the claim under that scope;
   - `mentions`: related, but neither supports nor refutes;
   - `cannot_tell`.
4. If you chose `mentions`, also say whether the passage is a **limit** on how far
   the claim should be trusted (`true`), or neutral context (`false`).
5. Say whether the claim's wording is **faithful** to the paper (`true` / `false`),
   whatever relation you chose for this particular passage.
6. Write a short note: what you read and why.

## How to fill the template

Edit `responses.template.json` in each case folder in place (or save it as
`responses.json`) and keep its structure.

- `reviewer`: your name or an initial.
- `date`: the day you did it, `YYYY-MM-DD`.
- For each item:
  - `relation`: one of `supports`, `refutes`, `mentions`, `cannot_tell`.
  - `limit`: `true` or `false` if the relation is `mentions`; otherwise leave `null`.
  - `claim_faithful`: `true` or `false`. Do not leave it `null`.
  - `note`: a sentence or two, with the page you used.
- Every item must be answered. "I cannot tell" is a valid answer (`cannot_tell`);
  an empty field is not.

Example of one filled item (made up, not from these papers):

    "R1": {
      "relation": "cannot_tell",
      "limit": null,
      "claim_faithful": false,
      "note": "p. 5: the passage is about a different quantity than the claim."
    }

## Rules

- Use only this folder and the two papers. You may search the paper text, use a
  dictionary, or look up a term.
- Do not look for the sheets' answers, an earlier review, or the code and project
  these sheets came from. Do not ask the person who sent you this folder about the
  content before you finish.
- Answer each item from your own reading. Your honest "I would not trust this"
  is as useful as a match.
- Write down when you start and finish each case. There is no time limit.

## Returning your work

Send back exactly two files: the filled `case-1/responses.template.json` and the
filled `case-2/responses.template.json`, plus your start and finish times and
whether you had read either paper before. Do not return the PDFs.

## If you also take the other test from the same sender

If the sender also gave you a separate test about reusing a research record, do that
one first and send it back before opening this folder. This folder uses wording from
that test (claim, support, limit) and may influence your answers there; the reverse
is a much smaller effect.

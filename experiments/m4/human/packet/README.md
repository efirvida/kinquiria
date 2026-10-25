# A colleague's research record

A colleague has sent you their research record on one paper: Meyer Forsting et al.
(2019), *Wind Energy Science* 4:369, about an actuator-line correction. They are not
available. You want to know what you can reuse from it, and how safely.

## What you have

| Path | What it is |
| --- | --- |
| `record/` | The record as first sent |
| `record-received/` | A second copy that arrived later from the same colleague |
| `research` | A command for reading a record. You need Node.js 22.19 or newer |
| `questions.md` | Six questions and a short feedback form |
| `answers.md` | Where you write your answers |

The paper's PDF is not included. You may download it if you want to.

## How to start

    ./research --help
    ./research check record
    ./research handoff record

The last command prints the handoff; `record/handoff.md` is the copy that was sent
with the record. You do not need to change or create any file in this folder
except `answers.md`.

On Windows, run `node tools/node_modules/@gentle-science/cli/dist/bin.js` instead
of `./research`.

You can also open any file in `record/`. They are plain JSON and text.

## Rules

- Use only this folder, the paper, and any tool you like (editor, shell, spreadsheet).
- Do not look at the gentle-science repository, its issues or its experiments
  until you have finished. They contain answers to similar questions.
- Do not ask the person who sent you this folder about the content.
- Write down when you start and when you finish. There is no time limit.
- "I don't know" or "the record doesn't say" is a valid answer.

When you are done, send back `answers.md`.

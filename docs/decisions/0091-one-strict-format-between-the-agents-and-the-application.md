# ADR-0091 — One strict format between the agents and the application

**Date:** 2026-12-26
**Status:** Accepted. The maintainer asked for one strict and uniform format in all that passes between the agents and the parts of the system, the answers to the person included, so that malformed or invented output damages nothing and visual widgets can be drawn over the answers. The shape below is open to change once it is used.
**Implementation:** decisions 1, 2, 4 and 6 built 2026-12-26; decision 3 as amended below; decision 5 for claims and for what was kept, as the amendment says.
**Extends:** [ADR-0013](0013-desktop-workbench.md), [ADR-0014](0014-agent-access-to-workspace-knowledge.md)

## Context

What a model writes reaches the records of a project by several roads, each with its own check:

- **Arguments of a tool.** Nearly every tool declares a strict JSON Schema, and Pi checks it before the tool runs.
- **Answers that are data.** Reviews go with a contract: a schema that the model is given, and a check of its answer written by hand beside it. Screening, the second reader of open problems, captions and printed tables look for a JSON object in the text and read its fields one by one. The extraction of claims has a third reader.
- **Results of a tool.** Each tool returns the object it likes. Nothing declares it or checks it, and a refusal is an error with free words.
- **Answers to the person.** Text with handles of passages. A claim, a table or a figure that the answer speaks about is only prose.

## Decision

1. **One language for the formats:** the subset of JSON Schema that `@kinquiria/core` already declares for the reports of a review, with one check that covers all of it. Today those reports are checked by code written field by field. A model can be given the schema as it is. Objects are strict: an unknown field is a problem.
2. **One call to ask a model for data.** It takes the instruction, the schema and what has to be true beyond the schema. It sends the schema, reads the answer, checks it, and gives the problems back to the model once. An answer that fails again is a failure of that item, said as such; no part of it is kept. No other code reads JSON from a model's text.
3. **One form for the result of a tool:** `ok` with data that follows the schema the tool declares, or `refused` with a code, a sentence and what to do next. The result is checked where it leaves the tool, so a mistake of ours is an error in a test and never a wrong fact for the agent.
4. **What a model names is looked for before anything is written.** An id exists, a page is in the document, a quote is on its page. What is not found is refused with its name. A schema says that a text has the shape of an id; only the records say that the thing exists.
5. **An answer to the person is prose with typed parts.** A part has a kind (a passage, a claim, a table, a figure, a comparison, a proposal), a version and the ids of what it shows. It never carries a copy of the data: what is drawn comes from the record, so a model cannot change a number on the way. A part that fails its check is shown as text.
6. **One test walks every tool** and fails when a schema is loose, a result is not declared, or a reader of model text exists outside the common call.

## Alternatives

- **The structured output of each provider.** It is not in every provider and model the application connects, and it says nothing about whether an id exists. It can be used under the common call where it is there.
- **The schema language of the protocol** (`workbench-server/src/schema.ts`). It gives types and checks, but it cannot be handed to a model.
- **Widgets that carry their data.** Simpler to draw, and a number could then differ from the record it claims to show.

## Consequences

- A strict schema refuses answers that a lenient reader accepted. The round of correction costs one more call for those.
- A format proves the shape of an answer, not that it is true. The checks of passages, the reviews and the person's decision stay as they are.
- Kinds and versions of parts are kept in conversations that already exist, so an old kind has to stay readable.

## Amendment — 2026-12-26, once built

- **Decision 2** is `askForData` in `core/src/model-answer.ts`. A model may put words or a code fence around its object, and may close it with a stray comma; those are read, because nothing of what it says changes. A field that is not declared, or a limit that is passed, goes back to it once with the reason. The report of a review keeps the leniency that ADR-0079 gives it: a field of its own that a model adds is left out, not refused.
- **Decision 3** does not add an envelope. A tool that refuses throws, and Pi already hands that to the model marked as an error, with the sentence that says what to do. A second mark inside the data would say the same thing twice. What a tool gives back is made by one function (`harness/src/tool-result.ts`), and its shape is the TypeScript type of the function behind it: declaring some hundred results a second time by hand would check only that two copies agree.
- **Decision 6** is `harness/extensions/messages.test.mjs`. Four places take an object whose fields the schema does not name (the arguments of another tool, a filter of the library, the selectors of a passage and a batch of checks). The test lists them with the reader that refuses what it does not know.
- **Decision 5** is built for the claims and for what was kept (2026-12-26). In a sentence, the id of a claim is drawn with its checks. Alone on a line, `[[C-004]]` draws a claim, `[[R-4645c63a]]` a kept figure or table, and `[[R-4645c63a -> R-9b01c2d3]]` what changed from one table to the other. The server looks for each id and keeps in the message only the place and the id; `results.card` reads the record when the page draws it. An id that is not found stays as text. A model does not always ask for the drawing: in the first pass with three models none did, and they copied the table by hand. So a kept result that an answer names and does not draw is drawn after the answer, at most three, and two versions of one table as what changed. The parts carry no version: they hold ids and no data, so there is no shape of theirs that can grow old. Passages keep the form of ADR-0029 and proposals that of ADR-0035.

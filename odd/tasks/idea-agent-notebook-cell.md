# Idea (parked): an agent cell that turns a prompt into notebook cells

Status: **idea, not scheduled.** The owner asked to note it and come back once the base works.

## The idea

A notebook cell of a new kind, the *agent cell*. The person writes a prompt in it. The agent receives the
notebook up to that cell and answers with cells that enter the notebook as ordinary cells: code, markdown, or
both. The answer becomes part of the document, not a chat message.

## What it builds on

- The maquette already draws a cell written by the agent, not run, with Run / Edit / Discard
  (`docs/design/mockups/notebook.html`, "Written by the agent").
- The proposal model: the agent proposes, the person accepts or rejects (`docs/design/identity.md`, proposal
  card; ADR-0046 for drawing the change being confirmed).
- The notebook protocol already reads and runs cells by id or index (ADR-0044; `cellIndex` in `notebook.run`).

## Open questions to think about later

1. **What the model receives.** Sources of the cells above the agent cell, always; outputs, only on request
   (they can be large, contain images, or hold sensitive data). A token limit is needed.
2. **Where the prompt lives.** In the cell's metadata, not as a new cell type in the file, so the `.ipynb`
   stays valid for Jupyter. The agent cell is a view-level element over ordinary metadata.
3. **How cells get in.** Inserting cells is not what `notebook.save` does today (it replaces one cell and
   requires the revision). It needs an insert operation, bound to the revision, and it must go through a
   confirmation card that shows the cells proposed (ADR-0046).
4. **Execution.** Generated code does not run until the person runs it. The current maquette says "Runs in
   fatigue-fe, sandboxed"; under the conda-only decision there is no OS sandbox, so that copy must change.
5. **Provenance.** Each inserted cell records the prompt and the agent session in its metadata, so a later
   claim or ledger record can point back to it.
6. **Refusal.** A prompt that contains credentials is refused, as the agent already refuses one
   (`guardPrompt` in `agent.ts`).

## Suggested first slice, when we get to it

Code and markdown only, the proposal shown as a card, Accept inserts the cells after the agent cell, Reject
removes nothing. No execution, no outputs sent to the model.

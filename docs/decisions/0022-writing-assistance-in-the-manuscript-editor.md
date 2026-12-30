# ADR-0022 — Writing assistance in the manuscript editor: three layers, edits that cannot break the science

**Date:** 2026-10-26
**Status:** Accepted (2026-12-10, acceptance review; layers 1 to 3 built, 2026-12-24). History: Proposed (no spike run)
**Implementation (2026-12-10):** layer 1 is built (phase M8, commits 1466f5e and 1b0476b): LTeX+ fetched after a confirmation, run offline as one process per project server, findings, the menu, quick fixes, the status item and the project's dictionary (`packages/workbench-server/src/managed-tool.ts`, `grammar-store.ts`); licences in ADR-0069. Layers 2 and 3, the check of decision 2 and suggesting were built later (see the amendments). The measurement of decision 9 needs people.
**Supersedes:** —
**Related:** [ADR-0006](0006-structural-locators.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0013](0013-desktop-workbench.md) decision 5; [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0021](0021-measuring-our-own-recall-and-extraction.md)

## Context

Paperpal, Writefull and Grammarly sell language help for researchers. Writefull and Overleaf now put it inside the LaTeX editor. Paperpal adds translation and a reference checker. Independent guides rate Grammarly weak on scientific register and LaTeX. Paperpal itself cites a Cambridge evaluation that found its suggestions the most useful of seven tools and noted that accuracy still varies.

ADR-0013 already decided the base of our answer: LTeX+ (LanguageTool, offline, MPL-2.0) as a language server, a grammar status item, and the agent's "Rewrite more clearly" in the context menu, with agent edits arriving as proposals in the same review flow as a coauthor's. What it did not settle:

- what a **style** suggestion is, beyond LanguageTool's rules;
- how to keep a rewrite from changing a number, a citation or a claim;
- what to do for authors who think in another language (the maintainer writes in Spanish);
- whether anything here sends the manuscript to a service.

Constraints:

1. **An edit may not change the science.** A hosted editor can turn "12%" into "about 10%" or move a `\cite`. Ours knows values, cites, labels and claim bindings, so it can check.
2. **The agent proposes** (ADR-0014). No language edit lands without acceptance.
3. **Offline by default.** The manuscript is unpublished work. Whatever leaves the machine is named, and chosen by a person per provider.
4. **No detector, no humanizer.** A detector says nothing reliable, and a humanizer exists to defeat disclosure.
5. **UI needs a mockup.** Nothing is drawn that a mockup page does not have ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).

## Decision

1. **Three layers, in this order of cost.**
   - **Layer 1, rules, offline.** LTeX+ as ADR-0013 says: spelling, grammar, punctuation, repeated words, a per-project dictionary, per-rule ignore. No model.
   - **Layer 2, style proposals.** The `writer` posture (ADR-0012) reads one paragraph or selection with its section role, and returns proposals: clearer sentence, tighter wording, register for the section (methods in past tense, passive where the field expects it), terminology consistent with the project's glossary. Each is a ghost-widget proposal with Accept and Reject.
   - **Layer 3, language pair.** The person writes in a source language and asks for a proposal in the target language, or asks for a check of a non-native draft. The proposal is a paragraph-level replacement shown against the original.

2. **Invariants are checked by code, before a proposal is shown.** For each proposal on a span, the following must be unchanged as multisets in the new text:
   - `\cite`, `\ref`, `\label` keys;
   - `\gsval{}` macros and any numeric literal inside math or with units;
   - inline and display math;
   - claim-binding anchors on the span.

   A proposal that fails is not hidden: it is shown as **blocked**, with the reason ("changes `\cite{lee2019}`"), so the person can still use it by hand. Blocked proposals are counted.

3. **What the style layer may not do.**
   - add or remove a claim, a citation or a number;
   - strengthen or weaken a hedge ("suggests" to "shows") without saying so in the proposal text. A change in modality is flagged as one.

4. **Section awareness is data, not prompt folklore.** The document schema (`packages/writing/src/schema.ts`) already knows sections and rules. The writer receives the section role and a short, versioned style note per section type. Phrase suggestions come from the person's own accepted text and from the open references in the library, never from a hidden corpus.

5. **Translation preserves structure.** Layer 3 treats the invariants of decision 2 as a hard constraint, in both directions. The source text is kept in the sidecar next to the accepted translation, so the person can see what was meant.

6. **Where text goes.** Layer 1 never leaves the machine. Layers 2 and 3 use the model provider the person already configured for the agent. The Settings view lists them, and a project can turn layers 2 and 3 off. Nothing is sent to a separate language-editing service.

7. **Provenance of the words.** An accepted proposal records its origin in the sidecar: layer, model, prompt version, time, and the original span. This is what ADR-0023 uses for the AI-use statement. Layer 1 suggestions accepted by a person are not counted as AI use.

8. **No detector and no humanizer.** Style editing exists to make writing clearer. It is not tuned against any detector, and nothing here advertises that it can evade one.

9. **Measured, not claimed.** Before the product says a layer "improves" writing, ADR-0021's method applies: a frozen set of paragraphs with human-edited targets, invariants violated per hundred proposals, acceptance rate, and cost.

## Options considered

### Option A — LanguageTool rules only

- **Pros:** Offline, free, already decided.
- **Cons:** No help with clarity, register or fluency; weak for non-native authors.
- **Rejected as the whole answer; kept as layer 1.**

### Option B — Embed a hosted editing service (Writefull, Paperpal, Grammarly)

- **Pros:** Mature, trained on scholarly text.
- **Cons:** Unpublished manuscripts leave the machine; the service cannot see ledger values, cites and claim bindings, so it cannot guarantee invariants; proprietary APIs; a vendor shutdown leaves a hole (OpenAI Prism will close on 2027-01-01).
- **Rejected because:** of constraints 1 and 3. A person may still use them outside the app.

### Option C — A fine-tuned local model for academic style

- **Pros:** Fully offline, domain-tuned.
- **Cons:** Training data, licence, weight size and an evaluation we do not have.
- **Rejected for now:** revisit after decision 9 shows where the general model falls short.

### Option D — An AI detector and a humanizer

- **Pros:** Competitors list them.
- **Cons:** Detectors are unreliable evidence; humanizers defeat the disclosure that ICMJE, COPE and JAMA ask for.
- **Rejected because:** of constraint 4.

## Consequences

### Positive

- Language help that cannot silently change a number or a citation, which a hosted editor cannot promise.
- One review flow for coauthors' edits, agent rewrites and language suggestions.
- The origin of every accepted rewrite is recorded, which makes the AI-use statement exact.
- Works offline for the common case.

### Negative

- **Invariant checking is not language understanding.** It catches changed numbers and keys. It cannot catch a rewrite that changes meaning in words. The person still reads every proposal.
- **Modality changes are hard to detect** automatically; the check will have false negatives.
- LTeX+ brings a Java runtime and LanguageTool's memory use (ADR-0013 consequences).
- A style layer built on a general model will be weaker than a Writefull-class model trained on millions of papers on pure fluency. We win on safety, not on polish.
- Translation of technical text is error-prone. Terms and symbols must come from the project glossary, which must exist.
- Layers 2 and 3 cost model calls per paragraph; a budget and a setting are needed.
- Needs mockup pages that do not exist (settings for layers, blocked-proposal state, language-pair control).

### Neutral

- Does not change what a claim or a check means.

## Compliance

- **ADR-0006:** proposals are anchored with the same selectors as comments.
- **ADR-0012:** layer 2 and 3 are `writer` tasks.
- **ADR-0013:** extends decision 5; the status item, menus and ghost widgets are the ones already in the mockups.
- **ADR-0014:** proposals bound to revisions.
- **ADR-0021:** measurement before claims.
- **[The mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification):** no UI before a mockup page.
- **Reconsider if:** a spike on the maintainer's own drafts shows that most blocked proposals are false alarms, or that acceptance of layer 2 proposals is low enough that rules plus the existing "Ask the agent" item are enough.

## Amendment: acceptance review (2026-12-10)

**Accepted.** Layers 2 and 3 were listed as waiting by ADR-0066 and are now built before the release. The macro `\gsval{}` of decision 2 is `\kqvalue{}` since [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md).

**Changes to the decision, to build with layer 2:**
1. The invariants checked before a proposal is shown include every `\kq…` macro of ADR-0068 with its argument, besides cites, labels, values and math.
2. The check compares keys and numbers; it cannot see a change of modality ("may" to "does"). The proposal card says what was checked, so the person knows the rest is theirs to read.
3. The sidecar that anchors a proposal to source text is designed before any layer 2 code (it is the open part of ADR-0034 as well).

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment: layer 3 as built (2026-12-24)

1. "Put it in English" and "Correct the language" are in *Ask the agent* of the text. With nothing selected they are about the paragraph the person is in.
2. The card has the two texts, one over the other. The suggestion between the lines has only the new one, because the person's own is the line above it (`files-manuscript.html#translate`).
3. The text the person wrote is the replaced text of the accepted proposal, so there is no second copy of it. *Show the text you wrote* brings it back (`#translated`).
4. The check of decision 2 is as strict as for a rewording, except for how each language writes a number: see the amendment below.
5. **Not built:** the measurement of decision 9.

## Amendment: numbers, the switch and the version of the instructions (2026-12-24)

1. **A number of a translated paragraph is compared by its value.** It is read as its language writes it, with the conventions of `Intl`: 1.500,5 in Spanish is 1,500.5 in English. Its digits, sign and unit stay. "1,500" left as it is from Spanish to English is another number, and blocks the suggestion.
2. **The language is read, not guessed.** That of the person's paragraph is read from its words on this computer and kept in the record (`sourceLanguage`). When it cannot be told (a paragraph under 40 characters, or a language that is seldom used in research), it is the main language of the manuscript (babel or polyglossia), else the only other language of the project. The region the manuscript names counts too: Mexican Spanish writes 1.5. When nothing says it, numbers are compared as they are written, and one such as "1,500" blocks the suggestion.
3. A numeral that a language does not write that way ("0.05" in Spanish, "Python 3.12") is the same number only as it stands.
4. Formulas, citations, labels and the macros of quantities (`\qty`) keep their writing. So does every number when the language does not change ("Correct the language").
5. **Decision 6:** *Let the agent translate your text*, in Settings › Writing (`manuscript.translate`), for a project or for all. Off, "Put it in English" is not in the menu and the server refuses a translation, also one the agent does not call so when it is long enough to tell. A better wording and "Correct the language" stay. There is no other switch for the wording alone (maintainer, 2026-12-24): one is enough.
6. **Decision 7:** each suggestion of the agent has the version of the instructions it was made with (`promptVersion`), a short hash of what the agent is told about suggesting a change to a manuscript. It does not cover the rest of the conversation.

## Addition of 2026-12-30: one mistake in one sentence

"Ignore it here" hides one rule in one sentence. The line that says it is the one LTeX+ itself offers ("hide false positive"): the rule, and an expression of the sentence where each formula and citation may be any other, so the sentence is still known when those change, and is marked again when its words do. It is kept in `grammar.json` (`ignoredHere`) beside the words and the rules. A folder that was worked on in VS Code brings the three lists (`.vscode/ltex.dictionary.*.txt`, `ltex.disabledRules.*.txt`, `ltex.hiddenFalsePositives.*.txt`). Settings › Writing › What you ignored lists the rules and the sentences, and marks each one again.

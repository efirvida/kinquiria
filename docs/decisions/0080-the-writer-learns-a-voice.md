# ADR-0080 — The writer learns a voice from the field, the journal and the person

**Date:** 2026-12-23
**Status:** Accepted (2026-12-30), with two parts withdrawn: see *As built*. The maintainer asked for a writer that learns from the referenced articles and takes a tone suited to the journals of the subject (2026-12-23).
**Implementation (2026-12-26):** decisions 1 (the person's own texts and the articles of the library), 2, 4, 5 and 6, and what is counted of decision 3. `workbench-server/src/voice.ts` counts, drafts and keeps the texts with their versions; Settings › About the project draws them (`renderer/views/settings/Voice.tsx`, mockup `settings-project.html`). A suggestion that repeats a source is kept as blocked and shown with that source, and the check before submitting lists the words a manuscript has in common with a source. The voice of one journal and the text of one manuscript came on 2026-12-30.
**Extends:** [ADR-0022](0022-writing-assistance-in-the-manuscript-editor.md) decision 4
**Related:** [ADR-0023](0023-pre-submission-readiness.md) decision 1, [ADR-0025](0025-project-descriptor.md), [ADR-0078](0078-seven-roles-and-one-setting-for-each.md)

## Context

ADR-0022 gives the writer a short note for each kind of section, and takes phrases only from the person's accepted text and from open works in the library. It does not say how a voice is learned, nor adapt it to a journal.

A study of everyday authors found that models come close to a style in structured texts such as news and email and fail with informal ones, with few examples ([2509.14543](https://arxiv.org/abs/2509.14543), abstract read). It did not test scientific writing.

## Decision (proposed)

1. **A project has a voice,** made from up to three sources, in this order when they differ: the person's own texts, the target journal, and the field's articles in the library.
2. **It is learned from texts the person can see:** full texts already in the library. The page lists them, and a person can leave any out. With too few, it says so and uses the general note.
3. **What can be counted is counted:** length of sentences and paragraphs, first person or passive, tense in each section, how citations enter the sentence, how strongly results are stated, order of the sections, usual terms. A model describes the rest in a few sentences.
4. **The voice is a page the person can read and edit,** with a version. It is never a hidden instruction. A person can change it for one manuscript.
5. **It is applied by section:** methods are not written like a discussion.
6. **It imitates manner, never sentences.** A draft that repeats a run of words from a source, outside a quotation, is blocked and shown with that source.
7. **It never changes what is claimed.** The limits of ADR-0022 hold: no new claim, citation or number, and a change in how strongly something is said is marked. A journal's taste for bold statements is not a reason to make one.
8. **Rules are not voice.** Word limits and required sections come from the journal's requirements (ADR-0023).
9. **It learns from corrections:** when a person often undoes the same kind of change, the application suggests a line for the voice, and the person accepts it.

## Alternatives

- **Train a model on the articles.** Costly, not possible with most providers, and more likely to repeat sentences.
- **Put whole articles in every request.** It copies content along with manner, and costs more each time.
- **A fixed list of tones.** Easy, and the same for every field.

## Consequences

**Positive:** drafts closer to what the journal prints and to how the person writes; the voice can be read and corrected.

**Negative:** a field's bad habits are learned too. A library of one group gives that group's voice. Texts by several authors blur the person's own.

## To settle in the detailed analysis

1. How many articles are enough, measured: a blind comparison by people of drafts with and without the voice.
2. How long a repeated run of words must be to block it.
3. Whether texts under a closed licence may be used to learn a voice on this computer, and what of them may reach a provider.
4. Two languages: a voice for each.

## Review of 2026-12-25: can it be built, and what does it give

It can be built without anything that is missing on a computer: the full texts are in the library and the counting needs no model. It gives something to every text the writer drafts, and it was the maintainer's own idea. It is worth building, in two parts: first decisions 1 to 5, 7 and 8 with the counted features and the page of the voice (a mockup first), and decision 6, which is a check of copied runs of words that is also useful alone; decision 9 (learning from corrections) after there is use to learn from. Still open and the maintainer's: whether texts under a closed licence may be read for it, and what of them may reach a provider. Until that is said, only the counts leave the texts, and no sentence of a source is sent.

## As built, 2026-12-30

- **The voice of a journal is learned from its articles in the library.** The window that chooses the texts has the journals there are, with how many articles of each; with one chosen, only those are read. The texts of the person still count first, and the window says so when some are chosen too.
- **A manuscript can have a text of its own**, on the same page. It begins as that of all the manuscripts, and can be given up. This is also how two languages have a voice each, which was left to settle.
- **A description by a model is withdrawn** (the last sentence of decision 3). It would send sentences of the articles to a provider, which their licences may not allow, to say in words what the person can write in the same box in a minute. What leaves the computer is the text the person reads, and nothing of a source.
- **Learning from corrections is withdrawn** (decision 9). That a change was undone says that the person did not want it, and not that they did not like its manner: most are undone for what they say. A line suggested from that would be a guess with their name. When a manner is not theirs, they write it in the box.
- **Texts under a closed licence are counted on this computer**, as they are already read and searched here; only the counts are kept.
- Still to be measured with people: how many articles are enough, and whether a draft with the voice is preferred to one without it.

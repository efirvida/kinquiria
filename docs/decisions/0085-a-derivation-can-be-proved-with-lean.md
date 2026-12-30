# ADR-0085 — A derivation can be proved with Lean

**Date:** 2026-12-24
**Status:** Accepted (2026-12-28), built. The maintainer asked for integration with Lean on 2026-12-24 and left the decisions of the work to the one who does it on 2026-12-27.
**Implementation:** the trial and what was built are told below, part by part.
**Related:** [ADR-0001](0001-scoped-versioned-checks.md), [ADR-0004](0004-local-first-scientific-extraction.md), [ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md), [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md), [ADR-0084](0084-a-result-of-the-person-is-evidence-of-a-claim.md)

## Context

The application checks what a paper says, what a run gave and whether a passage is where it is said to be. It checks nothing about the mathematics: a derivation in a manuscript is right because somebody read it. Lean 4 is a language in which a theorem and its proof are written and a small kernel checks the proof. Models now write a good part of such proofs, and the kernel is what makes that usable: a proof is accepted or not, whoever wrote it.

What it can and cannot say, for a researcher:

- It says that a conclusion **follows from the hypotheses as they are written in Lean**. It says nothing about whether the hypotheses hold in the world, nor about data.
- It does not say that the Lean statement means what the paper's sentence means. Going from one to the other is where models go wrong, and more in physics than in mathematics (FormalScience, ACL 2026).
- Mathlib covers much of mathematics. Physics and engineering are covered far less (PhysLean, Lean4Physics), so many applied derivations would need definitions that nobody has written.

## Decision

1. **Optional, and by project.** Nobody sees Lean until they add it. It is installed as the other managed tools are, with the size said before it starts: Lean and Mathlib took 11 GB in the trial.
2. **A Lean project lives in the project**, in its own folder, with its version of Lean and of Mathlib fixed in files that travel with it.
3. **The one editor, with Lean's own server.** `.lean` files open in the application's editor with errors, completion and hover. The goals at the cursor are shown in the dock.
4. **An equation or a statement of the manuscript, or a claim, can be tied to a theorem.** An equation already extracted as LaTeX (ADR-0004) is the natural start. The tie names the declaration, the revision of the Lean project and the text it was made on.
5. **What counts as proved is checked by the application**, on a whole build: the declaration exists, it uses no `sorry`, not even through another theorem, and no axiom beyond Lean's usual ones. If there are others they are listed. Marks in the editor are not used for this: Lean's reference warns that they appear even when a dependency is incomplete.
6. **Two facts, never one.** "Proved in Lean" is a mechanical check. "The statement says what the text says" is a judgment, made by a person with both texts side by side, and it is shown apart. Without it the text shows "Proved, statement not reviewed".
7. **A change breaks the tie, visibly.** If the sentence, the equation or the theorem changes, the mark goes out of date until it is checked again.
8. **The agent can help:** propose the statement, write the proof, repair it when Lean says no. It never marks a statement as reviewed, and it does not weaken a statement to make it pass without saying so.
9. **The paper can carry it:** a list of the proved statements with the declaration, the versions and the axioms, for the supplementary material.

## Alternatives

- **Only colour and run `.lean` files.** Cheap, and it gives nothing that VS Code does not. The value is in the tie with the text.
- **A computer algebra system instead** (SymPy in a notebook). It works today, is much easier, and is often enough to check an algebraic step. It is no proof. Both have their place, and the application should suggest the easy one first.
- **Make it part of every investigation.** Most empirical work would pay 11 GB and gain nothing.

## Consequences

- Errors in derivations, forgotten hypotheses above all, are found before a reviewer finds them.
- Writing a formal statement takes real work, even with a model. For an applied paper it will be used on a few key results.
- One more tool to install, fix the version of and keep working on three systems.
- "Proved" is a strong word for a reader. Decision 6 exists so that it is not used for more than it is.

## Trial, 2026-12-24

With Lean 4.37.1 and Mathlib v4.37.1 on a computer of 8 cores and 23 GB, on problems from Lean's site and one applied derivation from textbooks (the equivalent stress of Miner and Basquin).

- **It works, and the agent can write the proofs** of known mathematics: three of three accepted, one after a repair that Lean's message pointed at.
- **Decision 5 is needed as written.** A theorem with no `sorry` of its own compiled while it rested on one; the list of axioms showed it. The application reads that list and not the marks.
- **A hypothesis can be unnecessary for a reason of Lean and not of the subject.** The applied proof holds without `C > 0`, because in Lean `x / 0 = 0`. Another reason for decision 6: a person has to read the statement.
- **11 GB on disk and 4 minutes to install.** The size is said before it starts, and one copy of Mathlib is shared between projects with the same version.
- **The server is fast enough for the editor:** 7.5 s to open, 1.1 s after an edit, 0.02 s for the goals.
- **Lean's server is used directly, without `lean4monaco`.** Its licence is good (Apache-2.0), but it brings its own packaging of Monaco (`monaco-editor-wrapper`) beside the application's, and a plain client gave the errors and the goals.

## Trial of the check, 2026-12-28

On one file with an honest theorem, one with `sorry`, one that rests on it, one on an axiom of its own and one by `native_decide`; and on a file that puts a false theorem in without the kernel.

- **The list of axioms is not enough.** The false theorem put in with the kernel's check turned off rests on no axiom at all, so decision 5 as first written would call it proved. `leanchecker`, which comes with Lean, passes the compiled file through the kernel again and rejects it. What counts as proved needs both.
- **The axioms tell the others apart:** `sorry` in the theorem itself or through another, an axiom of the file, and the one `native_decide` adds.
- **They are read before any code of the file is loaded.** How each theorem reads, with its notation, needs that code, so it is asked after and apart.
- **One process for each step, one after another.** Reading the axioms and the statements took 1.9 GB each; both in one process went past 5 GB, and near 10 GB with no limit. The kernel's check took under 0.1 GB. Each step took 4 to 11 s.
- **One copy of Mathlib serves several projects** on Linux, by `LEAN_PATH`.

## The editor, as built, 2026-12-28

- **Reading a file runs it.** Lean runs what is written in a file to read it, as `#eval` or a macro. A notebook does not run when it is opened, so a Lean file does not either: the person says yes once in each project, and the answer is kept on their computer and not in the project, so that one that is received cannot bring it.
- **A mark holds only while the proof does.** Each check keeps the text it was made on. A theorem keeps its mark after a change when the file is the same from its beginning to the end of the theorem, for nothing after it can change it.
- **Lean's list of declarations leaves out what is written with `lemma`**, a word of Mathlib. Those are found in the text.
- **The memory that counts is Lean's own.** Lean's limit (`--memory`) counts the pages of Mathlib too, which are shared and given back: it stopped files that were right, depending on what else had been read. On Linux the application watches what is of the process alone, and ends it at 4 GB or half of the computer's memory. On the other systems, which do not say it, Lean's own limit is used, higher.
- **Symbols are written by their names** (`\R` is ℝ), with the table of Lean's own editor (`@leanprover/unicode-input`, Apache-2.0).

## A theorem as evidence, as built, 2026-12-28

- **The claim is what a theorem is tied to first.** A theorem that is proved now can be put under a claim, from the claim or from the theorem. An equation of the manuscript has a tie of its own (below).
- **What it states is more than its line.** `damage s n σ C m` says nothing without the definitions of `damage` and what that uses. The tie keeps the statement as Lean holds it with every definition of the file behind it, and with no notation, so a changed definition or symbol shows even when the line reads the same. Another proof of the same statement is the same evidence.
- **The person compares with the definitions in sight**, as the file has them. The answer is a check with their name on the evidence. In a draft it waits in the draft and enters the record when the claim is accepted. Other words in the claim make it old.
- **How it stands is read each time**, from the last check and the file as it is saved, with no process of Lean: proved, on a gap, changed since, stating something else, not accepted, or not there.
- **Lean makes theorems of its own** for each structure (`Load.mk.inj`). No line of the file has them, so they are not offered.

## The help of the agent, as built, 2026-12-28

- **One tool: what Lean says of a whole text**, saved or only tried. The agent mends its text by the answer and then suggests the change, which the person accepts or not. It is there only when Lean is on the computer.
- **What the agent writes runs isolated**, for reading a Lean text runs it: no network, Lean and its libraries to read, its own folder to write. A text that tried to read a file of the person was stopped, and what it wrote elsewhere did not reach the disk. Where a computer cannot isolate it, which today is all but Linux, the person is asked each time with the text in sight.
- **Tried with three models of different size**, on a file with a theorem that is true and one that is false as written (it said "less damage" where no cycle may have been done). The three proved the first, showed the second false with a counterexample that Lean accepted, and offered the missing hypothesis as a decision of the person. From a sentence in words, the smallest one wrote and proved a theorem; the person accepted the file, and the check of the editor gave *Proved*. What the passes mended: the agent could not read a Lean file, and the smallest model said that a theorem was proved and did not suggest its proof.
- **Only that answer says that something is proved.** The tool tells the agent not to change a statement to make a proof pass without saying so, and to leave to the person whether it states what the claim says.

## An equation and its theorem, as built, 2026-12-28

- **An equation is known by its label.** One with no label has nothing that stays when the text around it moves, so it is not offered. The menu of the label, or of a reference to it, asks which theorem proves it.
- **A theorem or a lemma of the text is tied in the same way (2026-12-30)**, by its label. It is known by the usual names of its environment, or by the `\newtheorem` of the document or of a package beside it. A definition, a remark or a conjecture is not offered: nobody proves them. The check before submitting counts statements apart from equations.
- **To tie them is to say that they state the same.** The window shows the equation, the statement and the definitions it uses, one over the other, and its button says it. So there is no "proved, not reviewed" for an equation: nobody ties one they have not compared.
- **Both texts are kept as they were compared.** The Details of the equation say when it is written in another way, and when the theorem has a gap, is not there, or states something else. Another name of the label and spaces are no change. It is said of the text on screen, before it is saved.
- **The check before submitting says it too**, with the place of the equation.
- **The list for the supplementary material is in the package to deposit** ([ADR-0093](0093-the-package-to-deposit-is-an-ro-crate-folder.md)): its README has each theorem Lean accepts in the files that go in, with its statement, the version, the axioms beyond Lean's own and the equation it is tied to. A theorem that is not in the list is said not to be proved. The Lean files go in with the code.
- **An accepted claim waits for the person when the theorem under it changes**, with the claims whose source was retracted or whose data changed. It is told with no page open.

## Decided after, 2026-12-28

- **F12 on a name of Mathlib or of Lean opens its page in Mathlib's documentation**, in the browser. Mathlib comes compiled, and its text would be 9 000 files more for what that page shows better. The page is of the latest Mathlib and not of the version that is installed, so a name that changed since may not be there.
- **A copy of Lean that the person installed is not used.** What says that a theorem is proved is a program written in Lean against one version of it; with another, its answer has not been tried, and "proved" is the one word here that must not be wrong. A project that has its own Lean goes on being checked with its own tools.
- **When a download has arrived whole, its row says that it is being unpacked.** With Lean it takes more than a minute.

## Two published derivations, 2026-12-30

- **With a derivative:** the growth of an animal in the model of West, Brown and Enquist (2001). Opus 5.6 wrote the published curve and proved that it satisfies the differential equation for every time from the first, and that the exponent of the paper is the same as the shorter one. Three checks of Lean, two minutes.
- **With an integral:** the life of a crack by the law of Paris, from its integral to the published formula. Haiku 5.5 did it in one minute.
- Both answers said what was not proved: that the solution is the only one, that the formulas are those of the paper, that the model describes the world. The formulas came from the question, for the articles were not in the library.

## What is left

- Mac and Windows: built, not tried. There, the agent's texts are asked about one by one.

## Sources

- Lean reference, *Validating proofs*: https://lean-lang.org/doc/reference/4.30.0/ValidatingProofs/
- Sizes, from users and not official: https://leanprover-community.github.io/archive/stream/113488-general/topic/Cache.20on.20GitHub.20Actions.html
- FormalScience: https://aclanthology.org/2026.acl-long.1057.pdf
- Lean4Physics: https://arxiv.org/abs/2510.26094
- LeanArchitect, theorems tied to a LaTeX text: https://arxiv.org/abs/2601.22554
- lean4monaco: https://context7.com/hhu-adam/lean4monaco/llms.txt?tokens=10000

## Review of 2026-12-25: can it be built, and what does it give

The trial shows it works. It serves the papers whose result rests on a derivation, not every paper, and it costs 11 GB of disk on each computer that uses it; Lean is not on this computer now. It is not rejected: the maintainer called it indispensable. It waits for two things that are the maintainer's: the disk for the install, and the mockups the record lists.

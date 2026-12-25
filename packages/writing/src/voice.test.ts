import assert from "node:assert/strict";
import { test } from "node:test";
import {
  copiedRuns,
  copiedRunsInLatex,
  joinVoices,
  measureVoice,
  runFinder,
  sentencesOf,
} from "./voice.js";

test("sentences end at a stop, and not at an abbreviation, an initial or a number", () => {
  assert.deepEqual(
    sentencesOf(
      "Smith et al. (2020) measured it, e.g. at 3.5 K. The result (Fig. 2) was clear! J. Doe agreed? Yes",
    ),
    [
      "Smith et al. (2020) measured it, e.g. at 3.5 K.",
      "The result (Fig. 2) was clear!",
      "J. Doe agreed?",
      "Yes",
    ],
  );
});

test("the manner of a text is counted: lengths, first person, passive, tense, caution, citations", () => {
  const methods =
    "The samples were prepared in air. They were then carefully tested at room temperature. Each joint was loaded until it broke.\n\nThe load was measured with a cell.";
  const m = measureVoice(methods);
  assert.equal(m.sentences, 4);
  assert.equal(m.words, 28);
  assert.equal(m.passive, 1);
  assert.equal(m.firstPerson, 0);
  assert.equal(m.past, 1);
  assert.deepEqual(m.sentenceWords, { middle: 7, low: 7, high: 8 });
  assert.equal(m.paragraphWords, 14);
  assert.equal(m.citations, 0);
  assert.equal(m.citationsInSentence, undefined);

  const discussion =
    "We show that the model fits the data. Our results suggest that damage may grow faster, as Smith et al. (2020) found. This is consistent with earlier work (Jones, 2019; Lee and Park, 2021) and with [12].";
  const d = measureVoice(discussion);
  assert.equal(d.sentences, 3);
  assert.equal(d.firstPerson, 2 / 3);
  assert.equal(d.passive, 0);
  assert.equal(d.past, 0);
  assert.equal(d.citations, 3);
  assert.equal(d.citationsInSentence, 1 / 3);
  assert.ok((d.caution ?? 0) > 50 && d.emphasis === 0);
});

test("in another language only what needs no list of words is counted", () => {
  const es = measureVoice("Las muestras fueron preparadas al aire. Se midió la carga.", false);
  assert.equal(es.sentences, 2);
  assert.equal(es.sentenceWords.middle, 5);
  for (const name of ["passive", "firstPerson", "past", "caution", "emphasis"] as const)
    assert.equal(es[name], undefined, name);
});

test("several texts give one voice, where a long text weighs as a short one", () => {
  assert.equal(joinVoices([]), undefined);
  assert.equal(joinVoices([measureVoice("")]), undefined);
  const short = measureVoice("We did it. We saw it. We left.");
  const long = measureVoice(
    Array.from({ length: 40 }, () => "The beam was loaded slowly by the machine.").join(" "),
  );
  const both = joinVoices([short, long, measureVoice("Corto. Breve.", false)]);
  assert.equal(both?.firstPerson, 0.5);
  assert.equal(both?.passive, 0.5);
  assert.equal(both?.sentences, 45);
});

test("a run of words taken from a source is found, with where it is in both", () => {
  const source =
    "Earlier work is cited here. The crack grows by a fixed amount in every block of the spectrum, which\nwas not expected by the authors. More follows.";
  const draft =
    "In our tests the crack grows by a fixed amount in every block of the spectrum, as others saw. We agree.";
  const [run, ...rest] = copiedRuns(draft, [
    { id: "S-1", text: "Nothing in common at all with it." },
    { id: "S-2", text: source },
  ]);
  assert.deepEqual(rest, []);
  assert.equal(run?.sourceId, "S-2");
  assert.equal(run?.words, 13);
  assert.equal(
    draft.slice(run?.from, run?.to),
    "the crack grows by a fixed amount in every block of the spectrum",
  );
  assert.equal(
    source.slice(run?.sourceFrom, run?.sourceTo),
    "The crack grows by a fixed amount in every block of the spectrum",
  );
});

test("a short run, and words between quotation marks, are not copied words", () => {
  const source = "The crack grows by a fixed amount in every block of the spectrum.";
  assert.deepEqual(
    copiedRuns("Here the crack grows by a fixed amount, we think.", [{ id: "S", text: source }]),
    [],
  );
  assert.deepEqual(
    copiedRuns(
      "They wrote “the crack grows by a fixed amount in every block of the spectrum” (p. 4).",
      [{ id: "S", text: source }],
    ),
    [],
  );
  assert.deepEqual(
    copiedRuns(
      "They wrote \\enquote{the crack grows by a fixed amount in every block of the spectrum}.",
      [{ id: "S", text: source }],
    ),
    [],
  );
  // Case, signs and line breaks do not hide a run; a lower limit finds a shorter one.
  assert.equal(
    copiedRuns("THE CRACK, grows by a\nfixed amount in every block.", [
      { id: "S", text: source },
    ])[0]?.words,
    10,
  );
  assert.equal(
    copiedRuns("Here the crack grows by a fixed amount.", [{ id: "S", text: source }], 5)[0]?.words,
    7,
  );
});

test("in a LaTeX text the words a reader reads are compared, and the places are those of the file", () => {
  const source = "The crack grows by a fixed amount in every block of the spectrum.";
  const tex =
    "% the crack grows by a fixed amount in every block of the spectrum\n\\section{Results}\nHere the \\emph{crack} grows by a fixed amount~\\cite{lee2019} in every block of the spectrum.\n\\begin{quote}the crack grows by a fixed amount in every block of the spectrum\\end{quote}\nThey say \\enquote{the crack grows by a fixed amount in every block of the spectrum}.";
  const runs = copiedRunsInLatex(tex, [{ id: "S", text: source }]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.words, 13);
  assert.equal(
    tex.slice(runs[0]?.from, runs[0]?.to),
    "the \\emph{crack} grows by a fixed amount~\\cite{lee2019} in every block of the spectrum",
  );
});

test("a draft says which texts share a run with it without keeping them", () => {
  const shares = runFinder("Here the crack grows by a fixed amount in every block, we think.");
  assert.equal(shares("The crack grows by a fixed amount in every block of the spectrum."), true);
  assert.equal(shares("The crack grows by a fixed amount."), false);
  assert.equal(runFinder("Too short.")("Too short."), false);
});

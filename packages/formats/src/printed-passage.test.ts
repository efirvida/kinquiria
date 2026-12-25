import assert from "node:assert/strict";
import { test } from "node:test";
import { passagesIn } from "./printed-passage.js";

const MAIN = `\\documentclass{article}
\\title{Fatigue life of bonded joints}
\\begin{document}
\\maketitle
\\begin{abstract}
Bonded glass-fibre joints see variable loading in service, yet design rules rely on constant tests. % the mean life
Across 48 coupons the mean life to failure rose to \\kqvalue{C-004/mean} cycles, \\emph{markedly} longer than the baseline layup.
\\end{abstract}
\\section{Introduction}
Cumulative fatigue damage is modelled as a linear sum over load blocks~\\cite{okonkwo2019}, and the rule of
Palmgren holds for the joints of this work.
\\input{results}
\\end{document}
`;
const RESULTS = `\\section{Results}
The scatter of the three batches overlaps. The specimens failed at the interface. We repeated the test in dry air.
The specimens failed at the interface. We repeated the test in salt water, where the coefficient was higher.
\\begin{figure}\\caption{Life of the coupons by batch.}\\end{figure}
`;
const words = (text: string) => text.split(" ").filter((word) => word !== "");
const find = passagesIn([MAIN, RESULTS]);
const at = (before: string, passage: string, after: string) => {
  const place = find({ before: words(before), words: words(passage), after: words(after) });
  return place && [MAIN, RESULTS][place.text]?.slice(place.from, place.to);
};

test("the words of a page are found in the source, whatever prints as something else", () => {
  assert.equal(
    at("rely on constant tests. Across", "48 coupons", "the mean life to failure"),
    "48 coupons",
  );
  // Cut at the end of a line, with a ligature, and in emphasis.
  assert.equal(
    at("Bonded glass-ﬁbre", "joints see variable", "load- ing in ser- vice,"),
    "joints see variable",
  );
  assert.equal(
    at("rose to 231 400 cycles,", "markedly longer", "than the baseline layup."),
    "markedly} longer",
  );
  // The value prints as a number and the citation as names: their neighbours say where they are.
  assert.equal(
    at("mean life to failure rose to", "231 400", "cycles, markedly longer than"),
    "\\kqvalue{C-004/mean}",
  );
  assert.equal(
    at(
      "damage is modelled as a",
      "linear sum over load blocks (Okonkwo et al., 2019)",
      ", and the rule of Palmgren",
    ),
    "linear sum over load blocks~\\cite{okonkwo2019}",
  );
  assert.equal(at("Figure 1:", "Life of the coupons", "by batch. 6"), "Life of the coupons");
  assert.equal(
    at("", "Fatigue life of bonded joints", "M. Alvarez"),
    "Fatigue life of bonded joints",
  );
});

test("the same words twice are told apart by what is around them, and otherwise are no place", () => {
  const twice = "The specimens failed at the interface.";
  assert.equal(at("", twice, ""), undefined);
  const second = find({
    before: [],
    words: words(twice),
    after: words("We repeated the test in salt water,"),
  });
  assert.equal(second?.from, RESULTS.lastIndexOf(twice));
  assert.equal(at("of somebody", "else entirely", "with other words"), undefined);
  assert.equal(at("", "", ""), undefined);
});

test("a long passage is found by its two ends", () => {
  const long =
    "The scatter of the three batches overlaps. The specimens failed at the interface. We repeated the test in dry air. The specimens failed at the interface. We repeated the test in salt water, where the coefficient was higher.";
  assert.equal(at("Results", long, "Figure 1: Life of")?.replace(/\s+/g, " "), long.slice(0, -1));
});

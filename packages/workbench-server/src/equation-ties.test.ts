import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { installFakeLean } from "../test-fixtures/install-fake-lean.mjs";
import { checkProofs, errorOf, withHarness } from "./test-support.js";

const LEAN = `def damage (n : Nat) : Nat :=
  n + 1

theorem grows (n : Nat) : n < damage n := by
  exact div_pos
`;
const EQUATION = "\\begin{equation}\\label{eq:grows}\n  n < D(n)\n\\end{equation}";
const PART = `${EQUATION}\nAs \\eqref{eq:grows} says.\n`;

test(
  "an equation is tied to the theorem that proves it, and a change of either of the two shows",
  { skip: process.platform === "win32" ? "the stand-in Lean is a script" : false },
  () =>
    withHarness(async (harness) => {
      const { call, raw, fixture, events } = harness;
      installFakeLean(join(dirname(fixture.registry), "tools", "lean"));
      const at = (path: string) => join(fixture.projectDir, path);
      const save = (path: string, text: string) => writeFileSync(at(path), text);
      mkdirSync(at("paper"));
      save(
        "paper/article.tex",
        "\\documentclass{article}\\begin{document}\n\\input{part}\n\\end{document}\n",
      );
      save("paper/part.tex", PART);
      save("grows.lean", LEAN);
      // It is asked from the part that is open, and it is of the whole manuscript.
      const path = "paper/part.tex";
      const tie = {
        path,
        label: "eq:grows",
        equation: EQUATION,
        theorem: { path: "grows.lean", name: "grows" },
      };
      assert.match(errorOf(await raw("proofs.tie", tie)).message, /grows is not proved/);
      await checkProofs(harness, "grows.lean");
      await call("proofs.tie", tie);
      assert.ok(events.some(({ event }) => event === "proofs.ties.changed"));
      const read = async () => {
        const { ties } = await call("proofs.ties", { path: "paper/article.tex" });
        assert.equal(ties.length, 1);
        const [one] = ties;
        assert.ok(one);
        return one;
      };
      const first = await read();
      assert.deepEqual(
        [first.state, first.now, first.file, first.line, first.states],
        ["proved", EQUATION, path, 1, "(n : Nat) : n < damage n"],
      );
      const claims = async () => {
        const { check } = await call("submission.check", { path: "paper/article.tex" });
        return (check?.sections.find(({ id }) => id === "claims")?.findings ?? [])
          .filter(({ kind }) => /^(equation|statement)s?_/.test(kind))
          .map(({ kind, values }) => [kind, values.why ?? values.n]);
      };
      assert.deepEqual(await claims(), [["equations_proved", "1"]]);

      // The package says which equation it is of, as long as the two are what was compared.
      const readme = async () => {
        await call("deposit.make", {});
        for (let n = 0; n < 200 && (await call("deposit.read", {})).making; n++)
          await new Promise((resolve) => setTimeout(resolve, 25));
        const { made } = await call("deposit.read", {});
        return readFileSync(at(join(made?.folder ?? "", "README.md")), "utf8");
      };
      assert.match(
        await readme(),
        /Its authors say that it states the equation `eq:grows` of `paper\/article\.tex`/,
      );

      // Another name of the label, and spaces, are the same equation; other signs are not.
      await call("manuscript.label.rename", { path, from: "eq:grows", to: "eq:more" });
      save(path, readFileSync(at(path), "utf8").replace("n < D", "n  <  D"));
      assert.equal((await read()).label, "eq:more");
      assert.deepEqual(await claims(), [["equations_proved", "1"]]);
      save(path, readFileSync(at(path), "utf8").replace("n  <  D", "n \\le D"));
      assert.deepEqual(await claims(), [["equation_differs", "equation"]]);
      assert.doesNotMatch(await readme(), /Its authors say/);
      save(path, PART.replaceAll("eq:grows", "eq:more"));

      // A lemma of the text, by the name that the main file gives to its environment.
      const lemma = "\\begin{satz}\\label{s:grows} The damage grows. \\end{satz}";
      save(path, `${PART.replaceAll("eq:grows", "eq:more")}${lemma}\n`);
      save(
        "paper/article.tex",
        "\\documentclass{article}\\newtheorem{satz}{Satz}\\begin{document}\n\\input{part}\n\\end{document}\n",
      );
      await call("proofs.tie", { ...tie, label: "s:grows", equation: lemma });
      const { ties } = await call("proofs.ties", { path });
      assert.deepEqual(
        ties.map(({ label, statement }) => [label, statement]),
        [
          ["eq:more", undefined],
          ["s:grows", true],
        ],
      );
      assert.deepEqual(await claims(), [
        ["equations_proved", "1"],
        ["statements_proved", "1"],
      ]);
      assert.match(await readme(), /the statement `s:grows` of `paper\/article\.tex`/);
      await call("proofs.untie", { path, label: "s:grows" });
      save(path, PART.replaceAll("eq:grows", "eq:more"));

      save("grows.lean", LEAN.replace("n + 1", "n + 2"));
      assert.equal((await read()).state, "changed");
      await checkProofs(harness, "grows.lean");
      assert.equal((await read()).state, "other");
      assert.deepEqual(await claims(), [["equation_differs", "other"]]);

      // The files take other names, and the tie goes with them.
      await call("files.rename", { from: "grows.lean", to: "more.lean" });
      assert.equal((await read()).path, "more.lean");
      save(path, "Nothing.\n");
      assert.equal((await read()).now, undefined);
      assert.deepEqual(await claims(), []);
      await call("proofs.untie", { path, label: "eq:more" });
      assert.deepEqual((await call("proofs.ties", { path })).ties, []);
      save(".kinquiria/equation-ties.json", "{");
      assert.match(errorOf(await raw("proofs.ties", { path })).message, /cannot be read/);
    }),
);

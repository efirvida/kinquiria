import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type BatchKnown,
  checkBatch,
  completeBatch,
} from "../src/renderer/views/analysis/far/batch-help.ts";

const DAY = 86400;
const queue = (name: string, maxSeconds: number, longest: string, gpus = 0) => ({
  name,
  cores: 48,
  memoryGb: 384,
  gpus,
  maxSeconds,
  longest,
});
const known: BatchKnown = {
  computer: "campus",
  words: {
    mark: "#SBATCH",
    options: [
      { write: "--partition=", also: ["-p "], about: "Its queue.", value: "queue" },
      { write: "--time=", also: ["-t "], about: "Its time.", value: "time" },
      { write: "--account=", also: ["-A "], about: "Its account.", value: "account" },
      { write: "--cpus-per-task=", also: ["-c "], about: "Its cores.", value: "cores" },
      { write: "--gres=", also: [], about: "Its cards.", value: "gpus" },
      { write: "--output=", also: ["-o "], about: "Its file.", offers: ["%x-%j.out"] },
      { write: "--exclusive", also: [], about: "Alone." },
    ],
    queues: [
      queue("short", 1200, "00:20:00"),
      queue("cpu", 4 * DAY, "4-00:00:00"),
      queue("gpu", 4 * DAY, "4-00:00:00", 4),
    ],
    accounts: ["blades"],
    cards: [{ queue: "gpu", write: "gpu:v100:1", most: 4 }],
    first: "cpu",
  },
  modules: ["gcc/9.4.0", "openmpi/4.1.4"],
  loaded: [],
  asked: "today",
  inWords: (seconds) => `${seconds} s`,
};
/** What is offered at the `|`, with what it takes the place of. */
const offered = (text: string) => {
  const cursor = text.indexOf("|");
  const source = text.replace("|", "");
  const answer = completeBatch(source, cursor, known);
  return answer && [source.slice(answer.from, cursor), answer.items.map(({ label }) => label)];
};
/** The words that are marked. */
const marked = (text: string, more: Partial<BatchKnown> = {}) =>
  checkBatch(text, { ...known, ...more }).map(({ from, to }) => text.slice(from, to));

it("offers the options that are not used yet, and the values that this computer has", () => {
  assert.deepEqual(offered("#!/bin/bash\n#SB|"), ["#SB", ["#SBATCH "]]);
  assert.deepEqual(offered("#SBATCH -p cpu\n#SBATCH --|\n#SBATCH -t 10"), [
    "--",
    ["--account=", "--cpus-per-task=", "--gres=", "--output=", "--exclusive"],
  ]);
  assert.deepEqual(offered("#SBATCH --partition=c|"), ["c", ["short", "cpu", "gpu"]]);
  assert.deepEqual(offered("#SBATCH -p cpu,g|"), ["g", ["short", "cpu", "gpu"]]);
  assert.deepEqual(offered("#SBATCH -p short\n#SBATCH --time=|"), ["", ["00:20:00"]]);
  assert.deepEqual(offered("#SBATCH --time |"), ["", ["4-00:00:00"]]);
  assert.deepEqual(offered("#SBATCH -A |"), ["", ["blades"]]);
  assert.deepEqual(offered("#SBATCH --gres=|"), ["", ["gpu:v100:1"]]);
  assert.deepEqual(offered("#SBATCH -o |"), ["", ["%x-%j.out"]]);
  assert.deepEqual(offered("module load gcc/9.4.0 open|"), ["open", known.modules]);
});

it("offers nothing where nothing is asked", () => {
  for (const text of ["|", "#|", "# a rem|", "srun |", "#SBATCH -p cpu |", "#SBATCHp|"])
    assert.equal(offered(text), undefined, text);
});

it("marks what would not be taken, and only what is known for sure", () => {
  assert.deepEqual(marked("#SBATCH -p cpu,nowhere\n#SBATCH -A other\n#SBATCH -c 64"), [
    "nowhere",
    "other",
    "64",
  ]);
  assert.deepEqual(marked("#SBATCH --partition=short\n#SBATCH --time=02:00:00"), ["02:00:00"]);
  assert.deepEqual(marked("#SBATCH -p short\n#SBATCH -t 20\n#SBATCH --gres=gpu:1"), ["gpu:1"]);
  // Of two queues, the one that gives more; with none that is known, nothing.
  assert.deepEqual(marked("#SBATCH -p short,gpu\n#SBATCH -t 1-0\n#SBATCH --gres=gpu:2"), []);
  assert.deepEqual(marked("#SBATCH -p nowhere\n#SBATCH -t 90-0"), ["nowhere"]);
  assert.deepEqual(marked("#SBATCH -t $LONG"), []);
  assert.deepEqual(marked("#!/bin/bash\n\n# why\ncd run\n#SBATCH -p nowhere \nsrun x"), [
    "#SBATCH -p nowhere",
  ]);
});

it("marks a module that is not there, unless another one could have brought it", () => {
  assert.deepEqual(marked("module load gcc openmpi/9 # as before\n"), ["openmpi/9"]);
  assert.deepEqual(marked("module load gcc\nmodule load hidden/1\nml $MY"), []);
  assert.deepEqual(marked("module use here\nmodule load hidden/1"), []);
  assert.deepEqual(marked("module load hidden/1", { loaded: ["gcc/9.4.0"] }), []);
  assert.deepEqual(marked("module load hidden/1", { modules: undefined }), []);
});

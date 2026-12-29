import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotebookChangeOffer } from "./notebook-gate.js";
import { type ScriptPort, scriptTools } from "./script-tools.js";

/** A script whose text is the next of `texts` after each question; its revision is its text. */
function script(texts: readonly string[]) {
  let at = 0;
  const offers: NotebookChangeOffer[] = [];
  const saved: { text: string; baseRevision: string }[] = [];
  const text = () => texts[Math.min(at, texts.length - 1)] ?? "";
  const tools = scriptTools({
    list: async () => [],
    read: async (path) => ({ path, revision: text(), text: text() }),
    save: async (input) => {
      saved.push(input);
      return { revision: input.text };
    },
    unavailable: () => undefined,
    run: async () => ({ runId: "R-1", status: "ok", outputs: "" }),
  });
  const ui = {
    hasUI: true,
    confirm: async (_title: string, _message: string, offer?: NotebookChangeOffer) => {
      if (offer !== undefined) offers.push(offer);
      at += 1;
      return true;
    },
  };
  const call = async (name: string, params: Record<string, unknown>) => {
    const tool = tools.find((one) => one.name === name);
    assert.ok(tool);
    return (await tool.execute({ path: "a.py", ...params }, { ui })).details as { status: string };
  };
  return { call, offers, saved };
}

const edit = { from: 2, source: "B", baseRevision: "a\nb\nc" };

test("a change to a script that moved is asked again, about its lines where they are now", async () => {
  const { call, offers, saved } = script(["a\nb\nc", "new\na\nb\nc"]);
  assert.equal((await call("script_edit", edit)).status, "saved");
  assert.deepEqual(
    offers.map((offer) => [offer.script?.from, offer.moved]),
    [
      [2, undefined],
      [3, true],
    ],
  );
  assert.equal(saved[0]?.text, "new\na\nB\nc");
  assert.equal(saved[0]?.baseRevision, "new\na\nb\nc");
});

test("a change whose lines are gone, or are there twice, is not written", async () => {
  for (const after of ["a\nother\nc", "b\nx\nb"]) {
    const { call, saved } = script(["a\nb\nc", after]);
    assert.equal((await call("script_edit", edit)).status, "conflict");
    assert.equal(saved.length, 0);
  }
});

test("a script that changed before it runs is asked about again", async () => {
  const { call, offers } = script(["a\nb", "a\nB"]);
  assert.equal((await call("run_script", {})).status, "ok");
  assert.deepEqual(
    offers.map(({ after, moved }) => [after, moved]),
    [
      ["a\nb", undefined],
      ["a\nB", true],
    ],
  );
});

test("a suggested script that waits is added and run with one question, which no earlier answer covers", async () => {
  for (const approved of [true, false]) {
    const done: string[] = [];
    let waits = true;
    const tools = scriptTools(
      {
        list: async () => [],
        read: async (path) => {
          if (waits) throw new Error("no such file");
          return { path, revision: "1", text: "print(1)\n" };
        },
        save: async () => ({ revision: "1" }),
        waiting: () =>
          waits
            ? {
                text: "print(1)\n",
                accept: async () => {
                  waits = false;
                  done.push("added");
                },
              }
            : undefined,
        unavailable: () => undefined,
        run: async () => {
          done.push("run");
          return { runId: "R-1", status: "ok", outputs: "1" };
        },
      },
      // The person said "don't ask again to run scripts": they had not seen this one.
      { permissions: { allows: () => true, grant: () => undefined } },
    );
    const asked: unknown[] = [];
    const ui = {
      hasUI: true,
      confirm: async (title: string, _message: string, offer?: NotebookChangeOffer) => {
        asked.push([title, offer?.after, offer?.script]);
        return approved;
      },
    };
    const run = tools.find((one) => one.name === "run_script");
    assert.ok(run);
    const { status } = (await run.execute({ path: "analysis/new.py" }, { ui })).details as {
      status: string;
    };
    assert.equal(status, approved ? "ok" : "declined");
    assert.deepEqual(done, approved ? ["added", "run"] : []);
    assert.deepEqual(asked, [["Add new.py and run it?", "print(1)\n", { lines: 1, fresh: true }]]);
  }
});

test("what is of a folder of another computer is asked about each time, and no answer is kept", async () => {
  const asked: { title: string; offer: NotebookChangeOffer | undefined }[] = [];
  const kept: string[] = [];
  const done: string[] = [];
  const port = (name: string): ScriptPort => ({
    list: async () => [],
    read: async (path) => ({ path, revision: "r", text: "#SBATCH -t 5\nsrun a" }),
    save: async () => {
      done.push(`save ${name}`);
      return { revision: "s" };
    },
    unavailable: () => undefined,
    run: async () => {
      done.push(`run ${name}`);
      return { runId: "R-1", status: "ok", outputs: "" };
    },
  });
  const tools = scriptTools(port("here"), {
    permissions: { allows: () => true, grant: (kind) => kept.push(kind) },
    there: (folder) => ({
      computer: `campus of ${folder}`,
      path: "/home/blades",
      notebooks: {} as never,
      scripts: port("there"),
    }),
  });
  const ui = {
    hasUI: true,
    confirm: async (title: string, _message: string, offer?: NotebookChangeOffer) => {
      asked.push({ title, offer });
      return { approved: true, remember: { scope: "everywhere" as const } };
    },
  };
  const call = async (name: string, params: Record<string, unknown>) =>
    (await tools.find((one) => one.name === name)?.execute({ path: "a.slurm", ...params }, { ui }))
      ?.details;
  await call("run_script", {});
  assert.deepEqual([asked.length, done], [0, ["run here"]]);
  await call("run_script", { folder: "F-1" });
  await call("script_edit", { folder: "F-1", from: 1, source: "#SBATCH -t 9", baseRevision: "r" });
  assert.deepEqual(done, ["run here", "run there", "save there"]);
  assert.deepEqual(kept, []);
  assert.deepEqual(
    asked.map(({ title, offer }) => [title, offer?.there]),
    [
      [
        "Run a.slurm on campus of F-1?",
        { folder: "F-1", computer: "campus of F-1", path: "/home/blades" },
      ],
      [
        "Change line 1 of a.slurm on campus of F-1?",
        { folder: "F-1", computer: "campus of F-1", path: "/home/blades" },
      ],
    ],
  );
});

test("without folders of other computers the tools do not speak of them", () => {
  assert.doesNotMatch(
    JSON.stringify(scriptTools(undefined).map((one) => one.parameters)),
    /folder/,
  );
});

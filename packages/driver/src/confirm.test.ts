import assert from "node:assert/strict";
import { test } from "node:test";
import { headlessUiCompat } from "./compat.js";
import { confirmDecision, permissionOffer, rememberOffer } from "./confirm.js";
import type { AgentScript, DialogAnswer, DialogRequest } from "./index.js";
import { ScriptedDriver } from "./index.js";

const offer = { kind: "run", notebook: "a/b.ipynb", cell: "cell 4", after: "x = 1" } as const;

test("a remember offer is read from the confirm options; anything malformed is not an offer", () => {
  assert.deepEqual(rememberOffer({ signal: undefined, remember: offer }), offer);
  assert.deepEqual(rememberOffer({ remember: { ...offer, kind: "edit", before: "x = 0" } }), {
    ...offer,
    kind: "edit",
    before: "x = 0",
  });
  assert.equal(rememberOffer(undefined), undefined);
  assert.equal(rememberOffer({}), undefined);
  assert.equal(rememberOffer({ remember: { ...offer, kind: "delete" } }), undefined);
  assert.equal(rememberOffer({ remember: { ...offer, after: 3 } }), undefined);
  const script = { lines: 5, fresh: true };
  assert.deepEqual(rememberOffer({ remember: { ...offer, script } })?.script, script);
  assert.equal(rememberOffer({ remember: { ...offer, before: 3 } }), undefined);
  // Where it is done is part of the question: without it, it would ask as if it were in the project.
  const there = { folder: "f-1", computer: "campus-cluster", path: "/home/blades/joint" };
  assert.deepEqual(rememberOffer({ remember: { ...offer, there } })?.there, there);
  assert.equal(
    rememberOffer({ remember: { ...offer, there: { folder: "f-1", computer: "campus" } } }),
    undefined,
  );
});

test("a decision keeps the scope only when the person approved with a known scope", () => {
  assert.deepEqual(confirmDecision(true), { approved: true });
  assert.deepEqual(confirmDecision(false), { approved: false });
  assert.deepEqual(confirmDecision(undefined), { approved: false });
  assert.deepEqual(confirmDecision("yes"), { approved: false });
  assert.deepEqual(confirmDecision({ approved: true, remember: { scope: "project" } }), {
    approved: true,
    remember: { scope: "project" },
  });
  assert.deepEqual(confirmDecision({ approved: true }), { approved: true });
  // A refusal never carries a remembered choice, and a scope nobody offered is ignored.
  assert.deepEqual(confirmDecision({ approved: false, remember: { scope: "everywhere" } }), {
    approved: false,
  });
  assert.deepEqual(
    confirmDecision({ approved: true, remember: { scope: "galaxy" } } as unknown as DialogAnswer),
    { approved: true },
  );
});

function uiWith(answer: DialogAnswer) {
  const seen: DialogRequest[] = [];
  const ui = headlessUiCompat(async (request) => {
    seen.push(request);
    return answer;
  });
  return { ui, seen };
}

test("the headless confirm raises a richer request and returns the decision when a remember offer is passed", async () => {
  const { ui, seen } = uiWith({ approved: true, remember: { scope: "notebook" } });
  const answer = await ui.confirm("Run cell 4?", "x = 1", { remember: offer } as never);
  assert.deepEqual(seen, [
    { kind: "confirm", title: "Run cell 4?", message: "x = 1", remember: offer },
  ]);
  assert.deepEqual(answer, { approved: true, remember: { scope: "notebook" } });
});

test("a refused or cancelled remember confirmation never reads as approved", async () => {
  for (const given of [false, undefined, { approved: false }] as DialogAnswer[]) {
    const { ui } = uiWith(given);
    const answer = (await ui.confirm("t", "m", { remember: offer } as never)) as unknown;
    assert.deepEqual(answer, { approved: false });
  }
});

test("every other confirmation stays a plain request and a plain boolean", async () => {
  const yes = uiWith(true);
  assert.equal(await yes.ui.confirm("Import?", "2 records"), true);
  assert.deepEqual(yes.seen, [{ kind: "confirm", title: "Import?", message: "2 records" }]);
  // Even a rich answer to a plain request cannot turn into a truthy object.
  const odd = uiWith({ approved: true, remember: { scope: "everywhere" } });
  assert.equal(await odd.ui.confirm("Import?", "2 records"), false);
  const no = uiWith(false);
  assert.equal(await no.ui.confirm("Import?", "2 records"), false);
});

test("a scripted dialog may be answered with a decision", async () => {
  const request: DialogRequest = {
    kind: "confirm",
    title: "Run cell 4?",
    message: "x = 1",
    remember: offer,
  };
  const script: AgentScript = {
    version: 1,
    steps: [
      { action: "prompt", text: "go" },
      { action: "dialog", request, answer: { approved: true, remember: { scope: "project" } } },
    ],
  };
  const events: string[] = [];
  const driver = await ScriptedDriver.create(script, async () => ({
    approved: true,
    remember: { scope: "project" },
  }));
  driver.subscribe((event) => events.push(event.type));
  await driver.prompt("go");
  assert.deepEqual(events, ["dialog"]);
  await driver.dispose();

  const wrong = await ScriptedDriver.create(script, async () => ({ approved: true }));
  await assert.rejects(wrong.prompt("go"), /dialog answer/);
  await wrong.dispose();
});

test("a job says which environment goes with it, and one that cannot be read is not taken for none", () => {
  const job = {
    kind: "job",
    computer: "tower",
    path: "a.py",
    queue: "cpu",
    maxSeconds: 60,
    cores: 1,
    memoryGb: 1,
    gpus: 0,
    before: "",
    runsOn: "queues",
    holder: "",
    code: "1",
    files: [],
  };
  const environment = { name: "fatigue-fe", lock: "1afcf942", bytes: 9 };
  assert.deepEqual(permissionOffer({ permission: { ...job, environment } }), {
    ...job,
    environment,
  });
  assert.deepEqual(permissionOffer({ permission: job }), job);
  assert.equal(permissionOffer({ permission: { ...job, environment: { name: 1 } } }), undefined);
  assert.equal(permissionOffer({ permission: { ...job, runsOn: "anywhere" } }), undefined);
});

test("a line and a copy of another computer are shown whole, or not taken for a permission", () => {
  const line = {
    kind: "line",
    computer: "campus",
    folder: "/home/a/joint",
    path: "mesh.slurm",
    line: "sbatch mesh.slurm",
    modules: ["gcc/12"],
    code: "srun true",
  };
  assert.deepEqual(permissionOffer({ permission: { ...line, leftOut: 0, extra: 1 } }), line);
  assert.equal(permissionOffer({ permission: { ...line, modules: "gcc" } }), undefined);
  const copy = { kind: "copy", computer: "campus", path: "a", to: "data/a", files: 1, bytes: 2 };
  assert.deepEqual(permissionOffer({ permission: copy }), copy);
  const there = { ...copy, there: true };
  assert.deepEqual(permissionOffer({ permission: there }), there);
  assert.equal(permissionOffer({ permission: { ...copy, bytes: "2" } }), undefined);
});

test("a tool of another program is shown with what is sent to it, or not taken for a permission", () => {
  const use = { kind: "connector", connector: "a-1", name: "A", tool: "find", sent: "{}" };
  assert.deepEqual(permissionOffer({ permission: { ...use, leftOut: 0 } }), use);
  assert.equal(permissionOffer({ permission: { ...use, sent: { a: 1 } } }), undefined);
});

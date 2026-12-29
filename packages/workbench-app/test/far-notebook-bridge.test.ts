import assert from "node:assert/strict";
import { test } from "node:test";
import {
  farNotebookBridge,
  farPath,
  ownPath,
} from "../src/renderer/views/analysis/far/far-bridge.ts";
import { isNotebook } from "../src/renderer/views/analysis/kinds.ts";

type Listener = (event: { event: string; data: unknown }) => void;

function rig(answer: unknown = {}) {
  const asked: [string, unknown][] = [];
  const listeners: Listener[] = [];
  const bridge = farNotebookBridge({
    request: (method: string, params: unknown) => {
      asked.push([method, params]);
      return Promise.resolve(answer);
    },
    subscribe: (listener: Listener) => {
      listeners.push(listener);
      return () => {};
    },
  } as never);
  const heard: unknown[] = [];
  bridge.subscribe((event) => heard.push(event));
  const request = bridge.request as unknown as (
    method: string,
    params: unknown,
  ) => Promise<unknown>;
  return {
    asked,
    heard,
    request,
    tell: (event: string, data: unknown) => listeners[0]?.({ event, data }),
  };
}

test("a notebook of there is asked of its folder, by the path it has there", async () => {
  const { asked, request } = rig({ runId: "r-1" });
  const path = farPath("f-1", "runs/forces.ipynb");
  assert.equal(ownPath(path), "runs/forces.ipynb");
  assert.deepEqual(await request("notebook.run", { path, cellId: "a" }), { runId: "f-1/r-1" });
  await request("notebook.cancel", { runId: "f-1/r-1" });
  assert.deepEqual(asked, [
    [
      "folders.notebook",
      { id: "f-1", method: "notebook.run", params: { path: "runs/forces.ipynb", cellId: "a" } },
    ],
    ["folders.notebook", { id: "f-1", method: "notebook.cancel", params: { runId: "r-1" } }],
  ]);
});

test("what is of the project is asked of the project, and nothing of there is said to be kept in it", async () => {
  const { asked, request } = rig();
  await request("settings.get", { scope: "project" });
  assert.deepEqual(asked, [["settings.get", { scope: "project" }]]);
  assert.deepEqual(await request("notebook.artifacts", { path: "f-1/a.ipynb" }), {
    artifacts: [],
    candidates: [],
  });
  assert.equal(asked.length, 1);
});

test("what a notebook of there tells comes with its folder, and one of the project with the same name is not heard", () => {
  const { heard, tell } = rig();
  tell("notebook.output", { path: "a.ipynb", runId: "r-1" });
  tell("files.changed", { paths: ["a.ipynb"] });
  tell("folders.notebook", {
    id: "f-1",
    event: "notebook.output",
    data: { path: "a.ipynb", runId: "r-1", output: 1 },
  });
  assert.deepEqual(heard, [
    { event: "notebook.output", data: { path: "f-1/a.ipynb", runId: "f-1/r-1", output: 1 } },
  ]);
});

test("only a notebook is opened in cells", () => {
  assert.equal(isNotebook("runs/forces.ipynb"), true);
  for (const path of ["mesh.slurm", "README.md", "fit.py", "ipynb"])
    assert.equal(isNotebook(path), false);
});

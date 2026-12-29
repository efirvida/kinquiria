import assert from "node:assert/strict";
import { test } from "node:test";
import {
  onlyTectonic,
  percentOf,
  type Readiness,
  type SetupTask,
  setupState,
  setupText,
  setupWords,
  sortSetup,
} from "../src/renderer/setup/setup-items.ts";

const release = { version: "0.87.0", host: "github.com", bytes: 30_000_000, programBytes: 75e6 };
const nothing: Readiness = {
  provider: { connected: [] },
  system: { name: "Fedora Linux 44" },
  sandbox: { available: false },
  pixi: { found: false, release },
  tex: { found: false, release },
  grammar: { installed: false, release },
  word: { installed: false, release },
  lean: { installed: false, release },
  memory: { installed: false, release },
  model: {
    name: "m",
    installed: false,
    host: "huggingface.co",
    choices: [{ id: "m", bytes: 118_000_000, licence: "MIT", found: 58, pace: 21 }],
  },
};
const task = (change: Partial<SetupTask> = {}) =>
  ({
    id: "APX-0001",
    kind: "managed_tool",
    owner: "app",
    tool: "pixi",
    state: "failed",
    host: "github.com",
    ...change,
  }) as SetupTask;

test("the state of an item: the download that runs, then what is here, then how the last download ended", () => {
  const mine: Readiness = { ...nothing, pixi: { found: true, version: "0.39", managed: true } };
  const own: Readiness = { ...nothing, pixi: { found: true, version: "0.39" } };
  assert.equal(setupState("pixi", nothing, undefined), "missing");
  assert.equal(setupState("pixi", mine, task({ state: "running" })), "downloading");
  assert.equal(setupState("pixi", mine, task()), "ready");
  assert.equal(setupState("pixi", own, undefined), "own");
  assert.equal(setupState("pixi", nothing, task()), "failed");
  assert.equal(setupState("pixi", nothing, task({ offline: true })), "offline");
  assert.equal(
    setupState("pixi", nothing, task({ mismatch: true } as Partial<SetupTask>)),
    "mismatch",
  );
  assert.equal(setupState("pixi", nothing, task({ state: "cancelled" })), "missing");
});

test("the question says where from and how big, from what the application knows; an item with no download has none", () => {
  assert.deepEqual(setupWords("pixi", nothing).facts, {
    from: "github.com",
    size: "30 MB",
    disk: "75 MB",
  });
  assert.equal(setupWords("meaning", nothing).facts?.from, "huggingface.co");
  assert.equal(setupWords("pixi", { ...nothing, pixi: { found: false } }).facts, undefined);
});

test("a copy of the person's own is never said to be the application's", () => {
  const words = (on: Partial<Readiness>) => setupWords("tectonic", { ...nothing, ...on }).here;
  assert.equal(
    words({ tex: { found: true, tool: "latexmk", distribution: "TeX Live 2025" } }),
    "TeX Live 2025 · your own copy, never changed by the application",
  );
  assert.equal(
    words({ tex: { found: true, tool: "tectonic", version: "0.15.0", managed: true } }),
    "Tectonic 0.15.0 · in the application’s folder",
  );
});

test("a download that went wrong says what happened and what works without it", () => {
  const words = setupWords("pixi", nothing);
  assert.equal(
    setupText("failed", words, task({ error: "The connection to github.com closed." })),
    "The connection to github.com closed. Nothing was installed. Until then, notebooks open but cannot run.",
  );
  assert.equal(
    setupText("failed", words, task({ error: "There is no room on the disk" })),
    "There is no room on the disk. Nothing was installed. Until then, notebooks open but cannot run.",
  );
  assert.match(setupText("offline", words, task()), /^There is no network, so pixi cannot/);
  const arrived = (done: number) =>
    setupText("downloading", words, task({ state: "running", progress: { done, total: 8 } }));
  assert.match(arrived(7), /^Downloading from /);
  assert.match(arrived(8), /is being unpacked/);
  assert.equal(percentOf(task({ progress: { done: 38, total: 100 } })), 38);
  assert.equal(percentOf(undefined), 0);
});

test("the optional things wait folded while something needed is missing; one being set up stays in view", () => {
  const states = {
    pixi: "missing",
    tectonic: "own",
    ltex: "missing",
    meaning: "downloading",
    memory: "ready",
  } as const;
  assert.deepEqual(sortSetup(states, true, true), {
    needs: true,
    missing: ["pixi", "meaning"],
    later: ["ltex"],
    done: ["tectonic", "memory"],
  });
  assert.deepEqual(sortSetup({ ...states, pixi: "ready" }, true, true), {
    needs: false,
    missing: ["ltex", "meaning"],
    later: [],
    done: ["pixi", "tectonic", "memory"],
  });
  assert.equal(sortSetup({ ...states, pixi: "ready" }, false, true).needs, true);
});

test("Tectonic beside a LaTeX of the person's own is offered, and kept by the application once it is here", () => {
  const own: Readiness = {
    ...nothing,
    tex: { found: true, tool: "pdflatex", own: { at: "/usr/bin", lacks: ["biber"] }, release },
  };
  assert.equal(setupState("tectonic", own, undefined), "own");
  assert.equal(setupState("tectonic", onlyTectonic(own), undefined), "missing");
  const both: Readiness = { ...own, tex: { ...own.tex, kept: { version: "0.17.0" } } };
  assert.equal(setupState("tectonic", onlyTectonic(both), undefined), "ready");
  assert.match(setupWords("tectonic", onlyTectonic(both)).here, /^Tectonic 0\.17\.0 /);
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { size } from "../src/renderer/views/environments/format.ts";
import { notebookStatus } from "../src/renderer/views/notebook/chrome.ts";
import { suggestedName } from "../src/renderer/views/notebook/envname.ts";

describe("sizes", () => {
  it("are written as the mockup writes them", () => {
    assert.equal(size(3.4e9), "3.4 GB");
    assert.equal(size(62e6), "62 MB");
    assert.equal(size(412_000), "412 KB");
    assert.equal(size(300), "300 B");
    assert.equal(size(undefined), "—");
  });
});

describe("the name proposed for an environment", () => {
  it("is the project's, as lower-case letters, digits, - and _", () => {
    assert.equal(suggestedName("Blade fatigue study"), "blade-fatigue-study");
    assert.equal(suggestedName("p1"), "p1");
    assert.equal(suggestedName("Ünï cödé!"), "n-c-d");
  });
  it("is `default` when the project has no usable name", () => {
    assert.equal(suggestedName(undefined), "default");
    assert.equal(suggestedName("???"), "default");
    assert.equal(suggestedName("x".repeat(80)).length, 40);
  });
});

const base = {
  state: "idle" as const,
  line: "Kernel: python · idle",
  open: true,
  cells: 3,
  position: 2,
  agentNotRun: 0,
  language: "Python",
};

describe("the status bar of a notebook", () => {
  it("names the environment and its Python when the kernel runs in one", () => {
    const status = notebookStatus({
      ...base,
      info: {
        available: true,
        language: "python",
        environment: "fatigue-fe",
        python: "3.12.4",
        lockfile: "e7f3a91c",
        sandboxed: false,
      },
    });
    assert.equal(status.environment?.text, "env fatigue-fe e7f3a91c");
    assert.equal(status.sandbox?.text, "Environment only");
    assert.deepEqual(
      status.end.map((item) => item.text),
      ["Cell 2 of 3", "Python 3.12.4"],
    );
  });

  it("says there is no environment, and that Python is not available, when there is none", () => {
    const status = notebookStatus({
      ...base,
      state: "none",
      line: "No kernel: no environment",
      info: { available: false, reason: "no environment", needsEnvironment: true },
    });
    assert.equal(status.environment?.text, "no environment");
    assert.deepEqual(
      status.end.map((item) => [item.text, item.disabled]),
      [
        ["Cell 2 of 3", true],
        ["Python not available", true],
      ],
    );
  });

  it("leaves the bar's own items when the server describes nothing", () => {
    const status = notebookStatus({ ...base, info: { available: true, language: "python" } });
    assert.equal(status.environment, undefined);
    assert.equal(status.sandbox, undefined);
  });
});

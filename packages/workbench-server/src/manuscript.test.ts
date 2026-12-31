import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { link, mkdir, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { isResponse } from "./protocol.js";
import type { Harness } from "./test-support.js";
import { errorOf, withHarness } from "./test-support.js";

const revisionOf = (text: string | Buffer) =>
  `sha256:${createHash("sha256").update(text).digest("hex")}`;
const read = (h: Harness, path = h.fixture.manuscript) =>
  readFileSync(join(h.fixture.projectDir, path), "utf8");
type Changed = { event: string; data: { path: string; revision: string } };
const manuscriptEvents = (h: Harness) =>
  h.events.filter((e) => e.event === "manuscript.changed") as Changed[];

test("list returns the .tex files with title, size and a sha256 revision", () =>
  withHarness(async (h) => {
    await mkdir(join(h.fixture.projectDir, "manuscript", "sections"), { recursive: true });
    await writeFile(join(h.fixture.projectDir, "manuscript", "sections", "methods.tex"), "\\input");
    await writeFile(join(h.fixture.projectDir, "notes.txt"), "not tex");
    await mkdir(join(h.fixture.projectDir, "node_modules", "x"), { recursive: true });
    await writeFile(join(h.fixture.projectDir, "node_modules", "x", "y.tex"), "hidden");
    const { files } = await h.call("manuscript.list", {});
    assert.deepEqual(
      files.map((f) => f.path),
      ["manuscript/main.tex", "manuscript/sections/methods.tex"],
    );
    const text = read(h);
    assert.deepEqual(files[0], {
      path: "manuscript/main.tex",
      title: "Fatigue life of bonded joints",
      document: true,
      bytes: Buffer.byteLength(text),
      revision: revisionOf(text),
    });
    assert.equal(files[1]?.title, undefined);
    assert.equal(files[1]?.document, undefined, "a part of a manuscript is not one");
  }));

test("read returns the text, its revision and the outline", () =>
  withHarness(async (h) => {
    const result = await h.call("manuscript.read", { path: h.fixture.manuscript });
    assert.equal(result.text, read(h));
    assert.equal(result.revision, revisionOf(read(h)));
    assert.deepEqual(
      result.outline.map((o) => [o.level, o.title, o.line]),
      [
        [2, "Introduction", 7],
        [2, "Methods", 10],
        [2, "Results", 13],
      ],
    );
  }));

test("read refuses a non-tex file, a path outside the project, a symlink and a missing file", () =>
  withHarness(async (h) => {
    await writeFile(join(h.fixture.projectDir, "notes.txt"), "x");
    await writeFile(join(h.fixture.dir, "outside.tex"), "secret");
    await symlink(join(h.fixture.dir, "outside.tex"), join(h.fixture.projectDir, "link.tex"));
    for (const path of ["notes.txt", "../outside.tex", "/etc/passwd.tex", "link.tex"]) {
      const response = await h.raw("manuscript.read", { path });
      assert.equal(errorOf(response).code, "rejected", path);
      assert.doesNotMatch(errorOf(response).message, /secret/);
    }
    assert.equal(errorOf(await h.raw("manuscript.read", { path: "nope.tex" })).code, "not_found");
  }));

test("save writes the text, returns the new revision and sends manuscript.changed", () =>
  withHarness(async (h) => {
    const before = await h.call("manuscript.read", { path: h.fixture.manuscript });
    const text = `${before.text}% edited\n`;
    const saved = await h.call("manuscript.save", {
      path: h.fixture.manuscript,
      text,
      baseRevision: before.revision,
    });
    assert.equal(saved.revision, revisionOf(text));
    assert.equal(read(h), text);
    assert.deepEqual(
      manuscriptEvents(h).map((e) => e.data),
      [{ path: h.fixture.manuscript, revision: saved.revision }],
    );
    // Without a confirmation: a person's own edit. The next save needs the new revision.
    const again = await h.raw("manuscript.save", {
      path: h.fixture.manuscript,
      text: "x",
      baseRevision: before.revision,
    });
    assert.equal(errorOf(again).code, "conflict");
  }));

test("save on a changed file is a conflict that names the current revision and writes nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("manuscript.read", { path: h.fixture.manuscript });
    const outside = `${before.text}% someone else\n`;
    await writeFile(join(h.fixture.projectDir, h.fixture.manuscript), outside);
    const response = await h.raw("manuscript.save", {
      path: h.fixture.manuscript,
      text: "mine",
      baseRevision: before.revision,
    });
    assert.equal(errorOf(response).code, "conflict");
    assert.deepEqual(errorOf(response).data, { revision: revisionOf(outside) });
    assert.doesNotMatch(errorOf(response).message, /sha256/);
    assert.equal(read(h), outside);
    assert.deepEqual(manuscriptEvents(h), []);
  }));

test("save is atomic: a temporary file replaces the old one by rename and none is left behind", () =>
  withHarness(async (h) => {
    const dir = join(h.fixture.projectDir, "manuscript");
    const before = await h.call("manuscript.read", { path: h.fixture.manuscript });
    // A second name for the same inode keeps the old bytes: an in-place write would change them.
    await link(join(dir, "main.tex"), join(dir, "old.txt"));
    const big = `${"% line\n".repeat(50_000)}${before.text}`;
    await h.call("manuscript.save", {
      path: h.fixture.manuscript,
      text: big,
      baseRevision: before.revision,
    });
    assert.equal(readFileSync(join(dir, "main.tex"), "utf8"), big);
    assert.equal(readFileSync(join(dir, "old.txt"), "utf8"), before.text);
    assert.deepEqual(readdirSync(dir).sort(), ["main.tex", "old.txt"]);
  }));

test("save is confined to .tex files inside the project", () =>
  withHarness(async (h) => {
    await writeFile(join(h.fixture.dir, "outside.tex"), "keep");
    await symlink(join(h.fixture.dir, "outside.tex"), join(h.fixture.projectDir, "link.tex"));
    await writeFile(join(h.fixture.projectDir, "notes.txt"), "keep");
    for (const path of [
      "../outside.tex",
      "link.tex",
      "notes.txt",
      "manuscript/../../outside.tex",
    ]) {
      const response = await h.raw("manuscript.save", {
        path,
        text: "overwritten",
        baseRevision: revisionOf("keep"),
      });
      assert.equal(errorOf(response).code, "rejected", path);
    }
    assert.equal(readFileSync(join(h.fixture.dir, "outside.tex"), "utf8"), "keep");
    assert.equal(readFileSync(join(h.fixture.projectDir, "notes.txt"), "utf8"), "keep");
    assert.deepEqual(manuscriptEvents(h), []);
  }));

test("proposals lists those targeting .tex files, each with status and inputsChanged", () =>
  withHarness(async (h) => {
    const { proposals } = await h.call("manuscript.proposals", {});
    assert.equal(proposals.length, 2);
    const byId = new Map(proposals.map((p) => [p.id, p]));
    const fresh = byId.get(h.fixture.freshProposalId);
    const stale = byId.get(h.fixture.staleProposalId);
    assert.deepEqual(
      [fresh?.status, fresh?.inputsChanged, fresh?.path],
      ["pending", false, h.fixture.manuscript],
    );
    assert.deepEqual([stale?.status, stale?.inputsChanged], ["pending", true]);
    assert.equal(fresh?.change.type, "replace");
    assert.equal(fresh?.rationale, "Say which joints.");
    const one = await h.call("manuscript.proposals", { path: h.fixture.manuscript });
    assert.equal(one.proposals.length, 2);
    const none = await h.call("manuscript.proposals", { path: "manuscript/other.tex" });
    assert.deepEqual(none.proposals, []);
  }));

test("proposals leaves out those that target something other than .tex", () =>
  withHarness(async (h) => {
    const { proposeChange } = await import("@kinquiria/harness");
    await writeFile(join(h.fixture.projectDir, "notes.md"), "alpha beta");
    await proposeChange({
      workspace: h.fixture.projectDir,
      proposalsRoot: h.fixture.proposalsRoot,
      target: "notes.md",
      change: { type: "replace", quote: "alpha", prefix: "", suffix: " beta", replacement: "a" },
    });
    const { proposals } = await h.call("manuscript.proposals", {});
    assert.equal(proposals.length, 2);
    assert.ok(proposals.every((p) => p.path.endsWith(".tex")));
  }));

test("accepting a fresh proposal changes the file, records it and sends manuscript.changed", () =>
  withHarness(async (h) => {
    const result = await h.call("manuscript.decide", {
      proposalId: h.fixture.freshProposalId,
      decision: "accept",
      confirmed: true,
    });
    assert.equal(result.status, "accepted");
    const text = read(h);
    assert.match(text, /Bonded joints fail by cumulative damage/);
    // Who looks at the files may say it a second time, with the same revision.
    const told = manuscriptEvents(h).map((e) => JSON.stringify(e.data));
    assert.deepEqual(
      [...new Set(told)],
      [JSON.stringify({ path: h.fixture.manuscript, revision: revisionOf(text) })],
    );
    const { proposals } = await h.call("manuscript.proposals", {});
    const fresh = proposals.find((p) => p.id === h.fixture.freshProposalId);
    assert.deepEqual([fresh?.status, fresh?.inputsChanged], ["accepted", false]);
    // A decided proposal is not decided twice.
    const again = await h.raw("manuscript.decide", {
      proposalId: h.fixture.freshProposalId,
      decision: "accept",
      confirmed: true,
    });
    assert.equal(errorOf(again).code, "rejected");
  }));

test("accepting the stale proposal marks it stale and changes no file", () =>
  withHarness(async (h) => {
    const before = read(h);
    const result = await h.call("manuscript.decide", {
      proposalId: h.fixture.staleProposalId,
      decision: "accept",
      confirmed: true,
    });
    assert.equal(result.status, "stale");
    assert.equal(read(h), before);
    assert.deepEqual(manuscriptEvents(h), []);
    const { proposals } = await h.call("manuscript.proposals", {});
    const stale = proposals.find((p) => p.id === h.fixture.staleProposalId);
    assert.deepEqual([stale?.status, stale?.inputsChanged], ["stale", true]);
    assert.equal(stale?.changed?.[0]?.path, h.fixture.manuscript);
  }));

test("a proposal made stale by a save of its words after listing applies nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("manuscript.read", { path: h.fixture.manuscript });
    const newer = before.text.replace("Joints fail", "Joints break");
    const saved = await h.call("manuscript.save", {
      path: h.fixture.manuscript,
      text: newer,
      baseRevision: before.revision,
    });
    const result = await h.call("manuscript.decide", {
      proposalId: h.fixture.freshProposalId,
      decision: "accept",
      confirmed: true,
    });
    assert.equal(result.status, "stale");
    assert.equal(read(h), newer);
    assert.equal(manuscriptEvents(h).length, 1);
    assert.equal(manuscriptEvents(h)[0]?.data.revision, saved.revision);
  }));

test("rejecting a proposal records it with the reason and changes no file", () =>
  withHarness(async (h) => {
    const before = read(h);
    const result = await h.call("manuscript.decide", {
      proposalId: h.fixture.freshProposalId,
      decision: "reject",
      reason: "not needed",
      confirmed: true,
    });
    assert.equal(result.status, "rejected");
    assert.equal(read(h), before);
    assert.deepEqual(manuscriptEvents(h), []);
    const { proposals } = await h.call("manuscript.proposals", {});
    const fresh = proposals.find((p) => p.id === h.fixture.freshProposalId);
    assert.deepEqual([fresh?.status, fresh?.reason], ["rejected", "not needed"]);
  }));

test("decide without confirmed true is refused and leaves the proposal pending", () =>
  withHarness(async (h) => {
    const before = read(h);
    for (const confirmed of [undefined, false]) {
      const response = await h.raw("manuscript.decide", {
        proposalId: h.fixture.freshProposalId,
        decision: "accept",
        ...(confirmed === undefined ? {} : { confirmed }),
      });
      assert.equal(errorOf(response).code, "confirmation_required");
    }
    assert.equal(read(h), before);
    const { proposals } = await h.call("manuscript.proposals", {});
    assert.equal(proposals.find((p) => p.id === h.fixture.freshProposalId)?.status, "pending");
    assert.deepEqual(manuscriptEvents(h), []);
  }));

test("decide refuses an unknown proposal and one that targets something other than .tex", () =>
  withHarness(async (h) => {
    const { proposeChange } = await import("@kinquiria/harness");
    await writeFile(join(h.fixture.projectDir, "notes.md"), "alpha beta");
    const other = await proposeChange({
      workspace: h.fixture.projectDir,
      proposalsRoot: h.fixture.proposalsRoot,
      target: "notes.md",
      change: { type: "replace", quote: "alpha", prefix: "", suffix: " beta", replacement: "a" },
    });
    for (const proposalId of ["P-missing", other.proposal.id]) {
      const response = await h.raw("manuscript.decide", {
        proposalId,
        decision: "accept",
        confirmed: true,
      });
      assert.equal(errorOf(response).code, "rejected", proposalId);
    }
    assert.equal(readFileSync(join(h.fixture.projectDir, "notes.md"), "utf8"), "alpha beta");
  }));

test("build without latexmk or Tectonic on PATH says so in words and starts no process", () =>
  withHarness(async (h) => {
    const names = [
      "spawn",
      "spawnSync",
      "exec",
      "execSync",
      "execFile",
      "execFileSync",
      "fork",
    ] as const;
    const stubs = names.map((name) => mock.method(childProcess, name, () => assert.fail(name)));
    syncBuiltinESMExports();
    try {
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "toolchain_unavailable");
      if (result.status !== "toolchain_unavailable") return;
      assert.match(result.reason, /latexmk/);
      assert.match(result.reason, /Tectonic/);
      assert.deepEqual(
        stubs.map((stub) => stub.mock.callCount()),
        names.map(() => 0),
      );
    } finally {
      mock.restoreAll();
      syncBuiltinESMExports();
    }
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/manuscript.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /child_process|pdflatex/);
    assert.equal(errorOf(await h.raw("manuscript.build", { path: "notes.txt" })).code, "rejected");
  }));

test("an outside edit of a .tex file sends manuscript.changed once, a save is not repeated", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { createFixtureProject } = await import("./fixture.js");
  const { createWorkbenchServer } = await import("./server.js");
  const { NOW } = await import("./test-support.js");
  const dir = await mkdtemp(join(tmpdir(), "wb-ms-watch-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
  });
  const events: { path: string; revision: string }[] = [];
  server.subscribe((event) => {
    if (event.event === "manuscript.changed") events.push(event.data as Changed["data"]);
  });
  const wait = async (until: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !until(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 50));
  };
  try {
    const outside = "\\title{Outside}\n";
    await writeFile(join(fixture.projectDir, fixture.manuscript), outside);
    await wait(() => events.length > 0);
    assert.deepEqual(events, [{ path: fixture.manuscript, revision: revisionOf(outside) }]);
    const response = await server.handle({
      id: "s1",
      method: "manuscript.save",
      params: {
        path: fixture.manuscript,
        text: "\\title{Mine}\n",
        baseRevision: revisionOf(outside),
      },
    });
    assert.ok(response.ok);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.deepEqual(
      events.map((e) => e.revision),
      [revisionOf(outside), revisionOf("\\title{Mine}\n")],
    );
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("an error may carry data.revision, and a response with any other data is not a response", () => {
  const error = { code: "conflict", message: "x" };
  assert.equal(isResponse({ id: "1", ok: false, error }), true);
  assert.equal(
    isResponse({ id: "1", ok: false, error: { ...error, data: { revision: "sha256:ab" } } }),
    true,
  );
  for (const data of [{}, { revision: 1 }, "sha256:ab", null, []])
    assert.equal(isResponse({ id: "1", ok: false, error: { ...error, data } }), false);
});

test("errors other than conflict carry no data", () =>
  withHarness(async (h) => {
    const response = await h.raw("manuscript.read", { path: "nope.tex" });
    assert.equal("data" in (errorOf(response) as object), false);
  }));

test("list names the main manuscript when project.yaml has locations.manuscript, and not otherwise", () =>
  withHarness(async (h) => {
    assert.equal((await h.call("manuscript.list", {})).main, undefined);
    const file = layoutPath(h.fixture.projectDir, "projectFile");
    await writeFile(
      file,
      `schema: kinquiria.project/1\nproject:\n  id: project-b7980a10\n  title: project\nlocations:\n  manuscript:\n    path: ${h.fixture.manuscript}\n`,
    );
    assert.equal((await h.call("manuscript.list", {})).main, h.fixture.manuscript);
  }));

const decide = (h: Harness, proposalId: string, decision: "accept" | "reject") =>
  h.call("manuscript.decide", { proposalId, decision, confirmed: true });

test("undoing an accepted change puts the text back as it was and offers the change again; the decision is kept", () =>
  withHarness(async (h) => {
    const before = read(h);
    await decide(h, h.fixture.freshProposalId, "accept");
    const { proposalId, reverted } = await h.call("manuscript.undoDecision", {
      proposalId: h.fixture.freshProposalId,
      confirmed: true,
    });
    assert.equal(reverted, true);
    assert.equal(read(h), before);
    assert.equal(manuscriptEvents(h).length, 2);
    const { proposals } = await h.call("manuscript.proposals", {});
    const one = (id: string) => proposals.find((p) => p.id === id);
    assert.equal(one(h.fixture.freshProposalId)?.status, "accepted");
    assert.deepEqual([one(proposalId)?.status, one(proposalId)?.inputsChanged], ["pending", false]);
    assert.deepEqual(one(proposalId)?.change, one(h.fixture.freshProposalId)?.change);
    // And it can be accepted again.
    assert.equal((await decide(h, proposalId, "accept")).status, "accepted");
    assert.match(read(h), /Bonded joints fail by cumulative damage/);
  }));

test("undoing a rejection offers the change again and changes no file", () =>
  withHarness(async (h) => {
    const before = read(h);
    await decide(h, h.fixture.freshProposalId, "reject");
    const undone = await h.call("manuscript.undoDecision", {
      proposalId: h.fixture.freshProposalId,
      confirmed: true,
    });
    assert.equal(undone.reverted, false);
    assert.equal(read(h), before);
    assert.deepEqual(manuscriptEvents(h), []);
    const { proposals } = await h.call("manuscript.proposals", {});
    assert.equal(proposals.find((p) => p.id === undone.proposalId)?.status, "pending");
  }));

test("a decision is not undone without the person, when none was made, nor once its words have changed", () =>
  withHarness(async (h) => {
    const proposalId = h.fixture.freshProposalId;
    const refused = async (confirmed?: boolean) =>
      errorOf(
        await h.raw("manuscript.undoDecision", {
          proposalId,
          ...(confirmed === undefined ? {} : { confirmed }),
        }),
      ).code;
    assert.equal(await refused(true), "rejected");
    await decide(h, proposalId, "accept");
    assert.equal(await refused(), "confirmation_required");
    const doc = await h.call("manuscript.read", { path: h.fixture.manuscript });
    const text = doc.text.replace("Bonded joints fail", "Bonded joints break");
    await h.call("manuscript.save", {
      path: h.fixture.manuscript,
      text,
      baseRevision: doc.revision,
    });
    assert.equal(await refused(true), "rejected");
    assert.equal(read(h), text);
  }));

test("a part belongs to the main manuscript that brings it in; the structure has its files and labels", () =>
  withHarness(async (h) => {
    const dir = join(h.fixture.projectDir, "manuscript");
    await mkdir(join(dir, "sections"), { recursive: true });
    await writeFile(
      join(dir, "main.tex"),
      "\\begin{document}\\section{One}\\label{sec:one}\n\\input{sections/results}\n\\end{document}\n",
    );
    await writeFile(
      join(dir, "sections", "results.tex"),
      "\n\\begin{table}\\label{tab:batches}\\end{table}\n\\kqvalue{C-004/mean}\\citep{one,two}\n",
    );
    await writeFile(join(dir, "loose.tex"), "\\label{eq:loose}\n");
    await writeFile(
      layoutPath(h.fixture.projectDir, "projectFile"),
      "schema: kinquiria.project/1\nproject:\n  title: P\nlocations:\n  manuscript:\n    path: manuscript/main.tex\n",
    );
    const whole = {
      root: "manuscript/main.tex",
      files: ["manuscript/main.tex", "manuscript/sections/results.tex"],
      labels: [
        { name: "sec:one", kind: "section", file: "manuscript/main.tex", line: 1 },
        { name: "tab:batches", kind: "table", file: "manuscript/sections/results.tex", line: 2 },
      ],
      outline: [{ level: 2, title: "One", file: "manuscript/main.tex", line: 1, number: "1" }],
      floats: [
        {
          kind: "table",
          line: 2,
          kept: [],
          pictures: [],
          file: "manuscript/sections/results.tex",
        },
      ],
      uses: [
        {
          macro: "kqvalue",
          argument: "C-004/mean",
          file: "manuscript/sections/results.tex",
          line: 3,
        },
        ...["one", "two"].map((argument) => ({
          macro: "cite",
          argument,
          file: "manuscript/sections/results.tex",
          line: 3,
          command: "citep",
        })),
      ],
    };
    assert.deepEqual(await h.call("manuscript.structure", { path: "manuscript/main.tex" }), whole);
    assert.deepEqual(
      await h.call("manuscript.structure", { path: "manuscript/sections/results.tex" }),
      whole,
    );
    const loose = await h.call("manuscript.structure", { path: "manuscript/loose.tex" });
    assert.deepEqual([loose.root, loose.files], ["manuscript/loose.tex", ["manuscript/loose.tex"]]);
    // A project that names no main file: the part finds the document of the folders over it that reads it.
    await writeFile(
      layoutPath(h.fixture.projectDir, "projectFile"),
      "schema: kinquiria.project/1\nproject:\n  title: P\n",
    );
    await writeFile(join(dir, "another.tex"), "\\begin{document}Alone.\\end{document}\n");
    assert.deepEqual(
      await h.call("manuscript.structure", { path: "manuscript/sections/results.tex" }),
      whole,
    );
    const still = await h.call("manuscript.structure", { path: "manuscript/loose.tex" });
    assert.equal(still.root, "manuscript/loose.tex");
  }));

test("a label is renamed in every file of the manuscript: where it is defined and where it is referred to", () =>
  withHarness(async (h) => {
    const dir = join(h.fixture.projectDir, "manuscript");
    await mkdir(join(dir, "sections"), { recursive: true });
    await writeFile(
      join(dir, "main.tex"),
      "\\documentclass{article}\\begin{document}\nSee \\ref{fig:life} and \\cref{tab:a, fig:life}.\n% \\ref{fig:life} in a comment stays\n\\input{sections/results}\n\\end{document}\n",
    );
    await writeFile(
      join(dir, "sections", "results.tex"),
      "\\begin{figure}\\label{fig:life}\\end{figure}\n\\begin{table}\\label{tab:a}\\end{table}\nfig:life as words stays.\n",
    );
    const rename = (from: string, to: string, path = "manuscript/sections/results.tex") =>
      h.raw("manuscript.label.rename", { path, from, to });
    // Refused before anything is written.
    assert.equal(errorOf(await rename("fig:life", "tab:a")).code, "conflict");
    assert.equal(errorOf(await rename("fig:life", "fig life")).code, "rejected");
    assert.equal(errorOf(await rename("fig:life", "fig:life")).code, "rejected");
    assert.equal(errorOf(await rename("fig:none", "fig:new")).code, "not_found");
    assert.match(readFileSync(join(dir, "main.tex"), "utf8"), /\\ref\{fig:life\}/);

    const done = await h.call("manuscript.label.rename", {
      path: "manuscript/sections/results.tex",
      from: "fig:life",
      to: "fig:cycles",
    });
    assert.equal(done.count, 3);
    assert.deepEqual(
      done.files.map(({ path, count }) => [path, count]),
      [
        ["manuscript/main.tex", 2],
        ["manuscript/sections/results.tex", 1],
      ],
    );
    assert.equal(
      readFileSync(join(dir, "main.tex"), "utf8"),
      "\\documentclass{article}\\begin{document}\nSee \\ref{fig:cycles} and \\cref{tab:a, fig:cycles}.\n% \\ref{fig:life} in a comment stays\n\\input{sections/results}\n\\end{document}\n",
    );
    assert.equal(
      readFileSync(join(dir, "sections", "results.tex"), "utf8"),
      "\\begin{figure}\\label{fig:cycles}\\end{figure}\n\\begin{table}\\label{tab:a}\\end{table}\nfig:life as words stays.\n",
    );
    // The revision it answers is the one the file has now.
    const read = await h.call("manuscript.read", { path: "manuscript/main.tex" });
    assert.equal(done.files[0]?.revision, read.revision);
  }));

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Methods } from "./methods.js";
import { createWorkbenchServer } from "./server.js";

const EXAMPLE = join(import.meta.dirname, "..", "..", "workbench-app", "example");

it("the example says what it promises with this version of the application, with no network and no model (ADR-0102)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-example-"));
  const projectDir = join(dir, "example");
  await cp(EXAMPLE, projectDir, { recursive: true });
  const server = createWorkbenchServer({
    projectDir,
    registry: join(dir, "libraries.json"),
    credentialsPath: join(dir, "credentials.json"),
    env: {},
  });
  const call = async <M extends keyof Methods>(method: M, params: Methods[M]["params"]) => {
    const answer = await server.handle({ id: method, method, params });
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.result as Methods[M]["result"];
  };
  try {
    const { path } = await call("library.libraries", {});
    assert.deepEqual(
      path.map(({ id, status }) => [id, status]),
      [["metabolic-scaling", "ok"]],
    );
    const { claims } = await call("ledger.claims", {});
    assert.deepEqual(
      claims.map(({ id, status }) => [id, status]),
      [
        ["C-001", "promoted"],
        ["C-002", "promoted"],
        ["C-003", "draft"],
      ],
    );
    // Its passages are still found in the articles.
    for (const id of ["C-001", "C-002"]) await call("ledger.claim.look", { id });
    const after = await call("ledger.claims", {});
    for (const claim of after.claims.slice(0, 2))
      assert.equal(claim.states["locator-validity"], "pass", claim.id);
    const { artifacts } = await call("notebook.artifacts", {
      path: "notebooks/metabolic-scaling.ipynb",
    });
    assert.deepEqual(artifacts.map(({ kind, intact }) => [kind, intact]).sort(), [
      ["figure", true],
      ["table", true],
    ]);
    // Nothing in it is old from its first day.
    const { claims: again } = await call("ledger.waiting", {});
    assert.deepEqual(again, []);
    // The figure the manuscript names is one of them.
    const tex = await readFile(join(projectDir, "manuscript", "paper.tex"), "utf8");
    const named = /\\kqfigure(?:\[[^\]]*\])?\{(R-[0-9a-f]{8})\}/.exec(tex)?.[1];
    const notes = await readdir(join(projectDir, ".kinquiria", "notes"));
    const texts = await Promise.all(
      notes.map((name) => readFile(join(projectDir, ".kinquiria", "notes", name), "utf8")),
    );
    assert.ok(texts.some((text) => text.includes(`id: ${named}`) && text.includes("type: figure")));
    // Every card of the map is there.
    const map = JSON.parse(
      await readFile(join(projectDir, "maps", "One exponent or several.canvas"), "utf8"),
    ) as { nodes: { file?: string }[] };
    for (const { file } of map.nodes)
      if (file !== undefined) await readFile(join(projectDir, file));
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

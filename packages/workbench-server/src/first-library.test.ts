/** A person's first project has a library to add to, without their making one (ADR-0067 decision 1). */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import type { Methods } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { NOW } from "./test-support.js";

test("a new project can take a folder of PDFs and a reference as soon as it is open", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wb-first-"));
  try {
    const projectDir = join(dir, "project");
    mkdirSync(join(projectDir, ".kinquiria"), { recursive: true });
    writeFileSync(
      layoutPath(projectDir, "projectFile"),
      "schema: kinquiria.project/1\nproject:\n  id: first-0001\n  title: First\n",
    );
    mkdirSync(join(dir, "papers"));
    writeFileSync(join(dir, "papers", "one.pdf"), "%PDF-1.4\n%%EOF\n");
    const server = createWorkbenchServer({
      projectDir,
      registry: join(dir, "data", "libraries.json"),
      dataDir: join(dir, "data"),
      now: () => NOW,
      watch: false,
    });
    const call = async <M extends keyof Methods>(method: M, params: Methods[M]["params"]) => {
      const answer = await server.handle({ id: "1", method, params });
      assert.ok(answer.ok, JSON.stringify(answer));
      return answer.result as Methods[M]["result"];
    };
    await call("project.prepare", {});
    const [own, ...more] = (await call("library.libraries", {})).path;
    assert.equal(more.length, 0);
    assert.deepEqual([own?.status, own?.name, own?.id], ["ok", "First", "first"]);
    assert.ok(existsSync(join(layoutPath(projectDir, "defaultLibrary"), "library")));
    const preview = await call("import.folder.preview", {
      folder: join(dir, "papers"),
      libraryId: own?.id ?? "",
    });
    assert.equal(preview.pdfs, 1);
    // The next time it is the same one.
    await call("project.prepare", {});
    assert.deepEqual(
      (await call("library.libraries", {})).path.map(({ id }) => id),
      ["first"],
    );
    await server.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

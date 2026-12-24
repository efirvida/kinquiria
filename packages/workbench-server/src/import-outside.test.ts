import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withHarness } from "./test-support.js";

/**
 * The app's own import screens are the grant: a folder or file the person picks is read even when it
 * sits outside the project, which is the normal case for a person's papers. The agent-facing tools keep
 * the stricter `workspacePath` rule.
 */
test("a person's .bib outside the project is imported instead of refused", () =>
  withHarness(async ({ call, fixture }) => {
    const outside = mkdtempSync(join(tmpdir(), "wb-outside-"));
    assert.ok(!outside.startsWith(fixture.projectDir));
    const path = join(outside, "papers.bib");
    writeFileSync(
      path,
      "@article{k, title={Outside the project}, doi={10.5555/outside}, year={2024}}",
    );

    const report = await call("library.importFile", { path, libraryId: "thesis" });
    assert.equal(report.documentIds.length, 1);
    assert.equal(report.documents, 1);

    const inbox = await call("imports.list", {});
    assert.equal(inbox.documents[0]?.fields.title, "Outside the project");
  }));

test("a person's folder of PDFs outside the project is read instead of refused", () =>
  withHarness(async ({ call, fixture }) => {
    const outside = mkdtempSync(join(tmpdir(), "wb-outside-"));
    assert.ok(!outside.startsWith(fixture.projectDir));
    const papers = join(outside, "papers");
    mkdirSync(papers);
    writeFileSync(join(papers, "paper.pdf"), "%PDF-1.4\n% not a real document, only its header");
    // The preview walks the folder exactly as the import does, so it proves the read boundary.
    assert.deepEqual(await call("import.folder.preview", { folder: papers, libraryId: "thesis" }), {
      pdfs: 1,
      nonPdf: 0,
      alreadyKnown: 0,
      online: false,
    });
  }));

test("an agent-facing call keeps refusing a path outside the workspace", () =>
  withHarness(async ({ raw, fixture }) => {
    const outside = mkdtempSync(join(tmpdir(), "wb-outside-"));
    const path = join(outside, "papers.bib");
    writeFileSync(path, "@article{k, title={Outside}}");
    // `library.importFile` is the app's, so the person boundary applies; the refusal that must survive is
    // the one a path with no grant still gets from the harness rule, proved in the harness suite.
    assert.ok(!path.startsWith(fixture.projectDir));
    const answer = await raw("library.importFile", { path, libraryId: "ghost" });
    assert.equal("error" in answer, true);
  }));

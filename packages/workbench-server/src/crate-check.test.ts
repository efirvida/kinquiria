import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkCrate } from "./crate-check.js";
import { validateResult } from "./protocol.js";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("each file of a package is the same, changed, missing or not known, and nothing outside it is looked at", async () => {
  const project = await mkdtemp(join(tmpdir(), "wb-crate-"));
  try {
    const folder = join(project, "other", "package");
    await mkdir(join(folder, "data"), { recursive: true });
    await writeFile(join(project, "mine.txt"), "mine");
    for (const name of ["same", "changed", "longer", "unsaid"])
      await writeFile(join(folder, "data", name), name);
    // A test on a system that lets nobody make a link goes on without it.
    const linked = await symlink(join(project, "mine.txt"), join(folder, "linked")).then(
      () => true,
      () => false,
    );
    const files = [
      { "@id": "data/same", sha256: sha("same"), contentSize: 4 },
      { "@id": "data/changed", sha256: sha("Changed"), contentSize: "7" },
      { "@id": "data/longer", sha256: sha("longer"), contentSize: "5" },
      { "@id": "data/unsaid" },
      { "@id": "data/missing", sha256: sha("x") },
      { "@id": "../../mine.txt", sha256: sha("mine") },
      { "@id": "https://example.org/a.csv" },
      ...(linked ? [{ "@id": "linked", sha256: sha("mine") }] : []),
    ].map((one) => ({ "@type": "File", ...one }));
    const graph = [
      { "@id": "ro-crate-metadata.json", about: { "@id": "./" } },
      { "@id": "./", "@type": "Dataset", hasPart: [{ "@id": "data/" }] },
      { "@id": "data/", "@type": "Dataset" },
      ...files,
    ];
    await writeFile(join(folder, "ro-crate-metadata.json"), JSON.stringify({ "@graph": graph }));
    const answer = await checkCrate(project, "other/package/ro-crate-metadata.json");
    assert.deepEqual(validateResult("crate.check", answer), []);
    assert.deepEqual(answer.files, [
      { path: "data", state: "same" },
      { path: "data/same", state: "same" },
      { path: "data/changed", state: "changed" },
      { path: "data/longer", state: "changed" },
      { path: "data/unsaid", state: "unknown" },
      { path: "data/missing", state: "missing" },
      ...(linked ? [{ path: "linked", state: "unknown" }] : []),
    ]);

    await writeFile(join(folder, "ro-crate-metadata.json"), "{}");
    await assert.rejects(checkCrate(project, "other/package/ro-crate-metadata.json"), {
      code: "rejected",
    });
    await assert.rejects(checkCrate(project, "none/ro-crate-metadata.json"), { code: "not_found" });
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

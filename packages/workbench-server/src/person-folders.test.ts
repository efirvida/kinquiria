import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { documentsFolder } from "./person-folders.js";

test("the folder of documents is the one of this computer, and the home when there is none", async () => {
  const home = await mkdtemp(join(tmpdir(), "wb-home-"));
  try {
    assert.equal(await documentsFolder(home, {}), home);
    await mkdir(join(home, "Documents"));
    assert.equal(await documentsFolder(home, {}), join(home, "Documents"));
    await mkdir(join(home, ".config"));
    await writeFile(
      join(home, ".config", "user-dirs.dirs"),
      '# a comment\nXDG_DOCUMENTS_DIR="$HOME/Documentos"\n',
    );
    assert.equal(await documentsFolder(home, {}), join(home, "Documents"), "it is not there");
    await mkdir(join(home, "Documentos"));
    assert.equal(await documentsFolder(home, {}), join(home, "Documentos"));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

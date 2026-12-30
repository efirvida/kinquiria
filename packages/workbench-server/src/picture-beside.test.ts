import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pictureBeside } from "./picture-beside.js";

test("the view of a file is a picture beside it, and no other file is written over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-beside-"));
  try {
    const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
    const asked = { path: "wing.vtk", picture: png };
    assert.deepEqual(await pictureBeside(dir, asked), { path: "wing.png" });
    assert.deepEqual(await pictureBeside(dir, asked), { path: "wing-2.png" });
    await assert.rejects(pictureBeside(dir, { ...asked, picture: "bm90" }), /Only a PNG/);
    const large = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(33 << 20)]);
    await assert.rejects(
      pictureBeside(dir, { ...asked, picture: large.toString("base64") }),
      /too large/,
    );
    await assert.rejects(pictureBeside(dir, { ...asked, path: "../wing.vtk" }));
    // One that is pasted has the name of what it is, and its kind is in its bytes.
    const picture = Buffer.from("ffd8ffe0", "hex").toString("base64");
    assert.deepEqual(await pictureBeside(dir, { path: "plan.md", picture, name: "../image" }), {
      path: "image.jpg",
    });
    assert.deepEqual(readdirSync(dir).sort(), ["image.jpg", "wing-2.png", "wing.png"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

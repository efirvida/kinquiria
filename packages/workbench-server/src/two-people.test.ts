import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { asPerson } from "@kinquiria/core/person";
import { withHarness } from "./test-support.js";

it("two people of one server are told apart, and neither covers what the other wrote (ADR-0101)", () =>
  withHarness(async ({ call, fixture }) => {
    const { path } = await asPerson("human:ana", () => call("notes.create", { title: "Idea" }));
    const read = await call("notes.read", { path });
    await asPerson("human:luis", () =>
      call("notes.write", { path, text: `${read.text}\nLuis`, baseRevision: read.revision }),
    );
    await assert.rejects(
      asPerson("human:ana", () =>
        call("notes.write", { path, text: `${read.text}\nAna`, baseRevision: read.revision }),
      ),
      /conflict|changed/,
    );
    const text = await readFile(join(fixture.projectDir, path), "utf8");
    assert.match(text, /human:ana/);
    assert.match(text, /Luis/);
  }));

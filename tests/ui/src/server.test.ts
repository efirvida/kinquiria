import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { startServer } from "./server.ts";
import { canonical, dependencies, fixtureDir, localize, verifyFixtures } from "./fixtures.ts";

test("pinned fixtures are complete, hash-verified and localized without modifying stored bytes", async () => {
  const entries = await verifyFixtures();
  for (const entry of entries.filter((e) => /javascript|css/.test(e.type))) {
    const original = await readFile(new URL(entry.file, fixtureDir), "utf8");
    for (const url of dependencies(original, entry.url, entry.type)) {
      assert.ok(entries.some((candidate) => canonical(candidate.url) === url), url);
    }
    const rewritten = localize(original, entries, entry.url, entry.type);
    assert.ok(!dependencies(rewritten, "http://127.0.0.1", entry.type).some((url) => !url.startsWith("http://127.0.0.1/")), entry.url);
  }
});

test("server serves pages and fixtures locally, returns 404 for missing or escaped files", async () => {
  const server = await startServer();
  try {
    const response = await fetch(`${server.origin}/mockups/manuscript-editor.js`);
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(text.includes('import("/__fixtures/'));
    assert.ok(!text.includes("https://esm.sh"));
    assert.equal((await fetch(`${server.origin}/missing.html`)).status, 404);
    assert.equal((await fetch(`${server.origin}/%2e%2e%2fpackage.json`)).status, 404);
    for (const entry of (await verifyFixtures()).filter((e) => /javascript|css/.test(e.type))) {
      const module = await fetch(`${server.origin}/__fixtures/${entry.file}`);
      assert.equal(module.status, 200, entry.url);
      for (const url of dependencies(await module.text(), `${server.origin}/__fixtures/${entry.file}`, entry.type)) {
        assert.ok(url.startsWith(`${server.origin}/__fixtures/`), url);
        assert.equal((await fetch(url)).status, 200, url);
      }
    }
    const fixture = (await verifyFixtures()).find((entry) => entry.url.includes("echarts"))!;
    const asset = await fetch(`${server.origin}/__fixtures/${fixture.file}`);
    assert.equal(asset.status, 200);
    assert.deepEqual(Buffer.from(await asset.arrayBuffer()), await readFile(new URL(fixture.file, fixtureDir)));
  } finally {
    await server.close();
  }
});

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createDailyLook, isNewer, lookForVersion } from "./app-version.js";

test("which of two versions is newer", () => {
  assert.equal(isNewer("v0.10.0", "0.9.9"), true);
  assert.equal(isNewer("0.9.9", "0.10.0"), false);
  assert.equal(isNewer("1.0.0", "1.0.0"), false);
  assert.equal(isNewer("1.0.0", "1.0.0-rc.1"), true);
  assert.equal(isNewer("1.0.0-rc.1", "1.0.0"), false);
  assert.equal(isNewer("nightly", "1.0.0"), false);
});

test("it says the newer version and its page, and never an address that is not of our releases", async () => {
  let status = 200;
  let body: unknown = {};
  const server = createServer((_request, response) => {
    response.statusCode = status;
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    const page = "https://github.com/efirvida/kinquiria/releases/tag/v0.5.0";
    body = { tag_name: "v0.5.0", html_url: page };
    assert.deepEqual(await lookForVersion("0.4.0", address), {
      state: "newer",
      version: "0.5.0",
      page,
    });
    assert.deepEqual(await lookForVersion("0.5.0", address), { state: "latest" });
    body = { tag_name: "v0.5.0", html_url: "https://example.org/kinquiria" };
    assert.deepEqual(await lookForVersion("0.4.0", address), { state: "unanswered" });
    status = 404;
    assert.deepEqual(await lookForVersion("0.4.0", address), { state: "latest" });
    status = 403;
    assert.deepEqual(await lookForVersion("0.4.0", address), { state: "unanswered" });
  } finally {
    server.close();
  }
  assert.deepEqual(await lookForVersion("0.4.0", address), { state: "unanswered" });
});

test("an installed application asks once a day, keeps what it found, and says nothing once it is installed", async () => {
  let asked = 0;
  let tag = "v0.5.0";
  let status = 200;
  const server = createServer((_request, response) => {
    asked += 1;
    response.statusCode = status;
    response.end(
      JSON.stringify({
        tag_name: tag,
        html_url: `https://github.com/efirvida/kinquiria/releases/tag/${tag}`,
      }),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const releases = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const dataDir = await mkdtemp(join(tmpdir(), "kq-version-"));
  let now = 1_000_000;
  const make = () => createDailyLook({ dataDir, releases, now: () => now });
  const page = "https://github.com/efirvida/kinquiria/releases/tag/v0.5.0";
  const newest = { version: "0.5.0", page, at: 1_000_000 };
  try {
    const look = make();
    // Two windows at once are one question, and another process reads what the first one found.
    assert.deepEqual(await Promise.all([look("0.4.0"), look("0.4.0")]), [{ newest }, { newest }]);
    assert.deepEqual(await make()("0.4.0"), { newest });
    assert.equal(asked, 1);
    assert.deepEqual(await look("0.5.0"), {});
    now += 25 * 60 * 60 * 1000;
    // The same version is no news again.
    assert.deepEqual(await look("0.4.0"), { newest });
    assert.equal(asked, 2);
    now += 25 * 60 * 60 * 1000;
    status = 500;
    assert.deepEqual(await look("0.4.0"), { newest });
    status = 200;
    tag = "v0.6.0";
    assert.equal((await look("0.4.0")).newest?.version, "0.6.0");
  } finally {
    server.close();
    await rm(dataDir, { recursive: true });
  }
});

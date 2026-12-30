import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { isNewer, lookForVersion } from "./app-version.js";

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

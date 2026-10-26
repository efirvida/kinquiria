import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inMemoryAuthCompat } from "./compat.js";
import { SdkDriver } from "./drivers.js";

const secret = "configured-provider-key-0123456789";

test("configured credentials enter AuthStorage in memory only", async () => {
  const auth = await inMemoryAuthCompat({ "fixture-configured": secret });
  assert.deepEqual(await auth.read("fixture-configured"), { type: "api_key", key: secret });
  assert.equal(await auth.read("absent"), undefined);
});

test("configured endpoint sends auth only as a header; stream, errors, prompt and files stay secret-free", async () => {
  const dir = await mkdtemp(join(tmpdir(), "driver-settings-"));
  const bodies: string[] = [];
  let requests = 0;
  const server = createServer(async (req, res) => {
    requests++;
    assert.equal(req.headers.authorization, `Bearer ${secret}`);
    let body = "";
    for await (const chunk of req) body += chunk;
    bodies.push(body);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const content of ["hello ", secret.slice(0, 10), secret.slice(10)])
      res.write(
        `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
      );
    res.write(
      `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    );
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  let driver: SdkDriver | undefined;
  try {
    driver = await SdkDriver.create({
      cwd: dir,
      agentDir: join(dir, "agent"),
      model: { provider: "fixture-configured", id: "fixture" },
      credentials: { "fixture-configured": secret },
      endpoint: { baseUrl: `http://127.0.0.1:${address.port}` },
      thinkingLevel: "low",
      onDialog: async () => undefined,
    });
    const events: unknown[] = [];
    driver.subscribe((event) => events.push(event));
    assert.equal(requests, 0, "creating a session performs no network request");
    await assert.rejects(driver.prompt(secret), /credential cannot be sent/);
    assert.equal(requests, 0);
    await driver.prompt("hello");
    assert.equal(requests, 1);
    assert.equal(JSON.stringify(bodies).includes(secret), false);
    assert.equal(JSON.stringify(events).includes(secret), false);
    assert.ok(JSON.stringify(events).includes("[REDACTED]"));
    assert.deepEqual(
      await readdir(dir),
      [],
      "no settings, credentials or session files are written",
    );
  } finally {
    await driver?.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

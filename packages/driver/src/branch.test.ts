import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SdkDriver } from "./drivers.js";

test("a conversation goes on from an earlier place in a file of its own", async () => {
  const dir = await mkdtemp(join(tmpdir(), "driver-branch-"));
  const told: string[][] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { messages } = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
    told.push(
      messages
        .filter(({ role }) => role === "user" || role === "assistant")
        .map(({ content }) =>
          typeof content === "string"
            ? content
            : (content as { text?: string }[]).map(({ text }) => text ?? "").join(""),
        ),
    );
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const say = (delta: object, finish_reason: string | null) =>
      res.write(
        `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      );
    say({ content: `answer ${told.length}` }, null);
    say({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const open = (from: { file?: string; at?: string } = {}) =>
    SdkDriver.create({
      cwd: dir,
      agentDir: join(dir, "agent"),
      model: { provider: "fixture-branch", id: "fixture" },
      credentials: { "fixture-branch": "a-key-of-this-test" },
      endpoint: { baseUrl: `http://127.0.0.1:${address.port}` },
      thinkingLevel: "low",
      session: { dir: join(dir, "sessions"), ...from },
      onDialog: async () => undefined,
    });
  const drivers: SdkDriver[] = [];
  try {
    const first = await open();
    drivers.push(first);
    await first.prompt("one");
    const at = first.sessionPlace;
    const file = first.sessionFile;
    assert.ok(at !== undefined && file !== undefined);
    await first.prompt("two");
    const before = await readFile(file, "utf8");
    const other = await open({ file, at });
    drivers.push(other);
    await other.prompt("two, better");
    assert.deepEqual(told.at(-1), ["one", "answer 1", "two, better"]);
    assert.notEqual(other.sessionFile, file);
    assert.equal(await readFile(file, "utf8"), before, "the first conversation stays as it was");
    await first.prompt("three");
    assert.deepEqual(told.at(-1), ["one", "answer 1", "two", "answer 2", "three"]);
  } finally {
    for (const driver of drivers) await driver.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

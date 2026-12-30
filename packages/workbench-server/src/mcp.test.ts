import assert from "node:assert/strict";
import { test } from "node:test";
import { createMcpPeer, type McpHost } from "./mcp.js";

type Message = Record<string, unknown> & { result?: Record<string, unknown> };
function peer(call: McpHost["call"] = async () => ({ content: [{ type: "text", text: "done" }] })) {
  const said: Message[] = [];
  const waiting: ((message: Message) => void)[] = [];
  const host: McpHost = {
    info: { name: "app", title: "App", version: "1" },
    instructions: () => "How to use it.",
    tools: async () => [{ name: "look", description: "Looks", inputSchema: { type: "object" } }],
    prompts: () => [{ name: "bring", title: "Bring", description: "Brings", text: "Bring it." }],
    call,
  };
  const mine = createMcpPeer(host, (message) => {
    const next = waiting.shift();
    if (next === undefined) said.push(message);
    else next(message);
  });
  const send = (message: unknown) =>
    mine.receive(typeof message === "string" ? message : JSON.stringify(message));
  return {
    send,
    said,
    ask(message: unknown): Promise<Message> {
      const answer = new Promise<Message>((resolve) => waiting.push(resolve));
      send(message);
      return answer;
    },
  };
}
const request = (method: string, params: object = {}, id: unknown = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});
const NOW = {
  _meta: {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
  },
};

test("a program of the versions with a session begins with initialize, and is called by its name", async () => {
  const names: string[] = [];
  const { ask, send, said } = peer(async (_name, _params, { client }) => {
    names.push(client);
    return { content: [] };
  });
  const begun = await ask(
    request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "claude-code", version: "3" },
    }),
  );
  assert.equal(begun.result?.protocolVersion, "2025-06-18");
  assert.equal(begun.result?.instructions, "How to use it.");
  assert.equal(begun.result?.resultType, undefined);
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.deepEqual(said, [], "a notification has no answer");
  await ask(request("tools/call", { name: "look", arguments: {} }));
  assert.deepEqual(names, ["claude-code"]);
  const unknown = await ask(request("initialize", { protocolVersion: "1999-01-01" }));
  assert.equal(unknown.result?.protocolVersion, "2025-11-25");
});

test("a program of the version without a session asks what there is, and each answer says that it is whole", async () => {
  const { ask } = peer();
  const found = await ask(request("server/discover", NOW));
  assert.equal(found.result?.resultType, "complete");
  assert.match(JSON.stringify(found.result?.supportedVersions), /2026-07-28/);
  const list = await ask(request("tools/list", NOW));
  assert.equal(list.result?.resultType, "complete");
  assert.equal(list.result?.ttlMs, 0);
  const later = { _meta: { "io.modelcontextprotocol/protocolVersion": "2031-01-01" } };
  const refused = await ask(request("tools/list", later));
  assert.equal((refused.error as { code: number }).code, -32022);
  const got = await ask(request("prompts/get", { ...NOW, name: "bring" }));
  assert.match(JSON.stringify(got.result?.messages), /Bring it\./);
});

test("what is not a message, a method or a tool is refused with its number, and the line goes on", async () => {
  const { ask } = peer(async () => {
    throw new Error("a path of this computer");
  });
  const code = async (message: unknown) => ((await ask(message)).error as { code: number }).code;
  assert.equal(await code("{half"), -32700);
  assert.equal(await code([request("ping")]), -32600);
  assert.equal(await code(request("resources/list")), -32601);
  assert.equal(await code(request("tools/call", { name: "constructor" })), -32602);
  const inside = await ask(request("tools/call", { name: "look" }));
  assert.deepEqual(inside.error, { code: -32603, message: "Internal error" });
  assert.deepEqual((await ask(request("ping"))).result, {});
});

test("a call that the other side stops is stopped, and nothing is said of it", async () => {
  let stopped = false;
  const { ask, send, said } = peer(
    (_name, _params, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => {
          stopped = true;
          reject(new Error("stopped"));
        }),
      ),
  );
  send(request("tools/call", { name: "look" }, "slow"));
  await new Promise(setImmediate);
  send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "slow" } });
  await ask(request("ping"));
  assert.equal(stopped, true);
  assert.deepEqual(said, []);
});

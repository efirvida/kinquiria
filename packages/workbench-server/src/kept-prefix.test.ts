/**
 * A provider reads again at a small price what a request has in common with the one before, from its beginning. So
 * a request of a conversation is the one before with something after it: nothing of what was said is written again.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type Asked, modelServer } from "./test-model-server.js";
import { withHarness } from "./test-support.js";

/** What a provider reads first of a request, in its order: the tools, the instructions and what was said. */
const parts = ({ text }: Asked): string[] => {
  const { tools, messages } = JSON.parse(text) as { tools: unknown[]; messages: unknown[] };
  return [...tools, ...messages].map((part) => JSON.stringify(part));
};

test("each request of a conversation begins with the whole of the one before, whatever the person looks at", async () => {
  const server = await modelServer((asked) =>
    asked.text.includes("second question") && !asked.messages.some(({ role }) => role === "tool")
      ? { call: "study_plan", input: {} }
      : "Done.",
  );
  try {
    await withHarness(async ({ call, fixture }) => {
      mkdirSync(join(fixture.projectDir, "data"), { recursive: true });
      writeFileSync(join(fixture.projectDir, "data/a.csv"), "n\n1\n");
      writeFileSync(join(fixture.projectDir, "data/b.csv"), "n\n2\n");
      await call("providers.connect", {
        id: "ollama",
        authMethod: "local",
        baseUrl: server.baseUrl,
      });
      const model = { provider: "ollama", id: "talk", family: "talk" };
      await call("routing.set", { scope: "user", kind: "conversation", model });
      const { sessionId } = await call("agent.session.create", { kind: "research" });
      const say = async (text: string) => {
        await call("agent.prompt", { sessionId, text });
        for (let i = 0; i < 1000; i++) {
          const { sessions } = await call("agent.sessions", {});
          if (sessions.find((one) => one.id === sessionId)?.state !== "working") return;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.fail("it did not answer");
      };
      const looking = (request: Asked) =>
        request.messages.filter(({ content }) => JSON.stringify(content).includes("Open file:"));

      await call("agent.looking", { view: "files", file: { path: "data/a.csv" } });
      await say("the first question");
      await call("agent.looking", { view: "files", file: { path: "data/b.csv" } });
      await say("the second question");
      await say("the third question");

      assert.equal(server.asked.length, 4);
      for (const [at, request] of server.asked.entries()) {
        const before = server.asked[at - 1];
        if (before === undefined) continue;
        const was = parts(before);
        assert.deepEqual(parts(request).slice(0, was.length), was, `request ${at + 1}`);
      }
      // It is told where the person is, and told again only when they move.
      const [first, , , final] = server.asked as [Asked, Asked, Asked, Asked];
      assert.equal(looking(first).length, 1);
      assert.match(JSON.stringify(looking(first)), /data\/a\.csv/);
      assert.equal(looking(final).length, 2);
      assert.match(JSON.stringify(looking(final).at(-1)), /data\/b\.csv/);
    });
  } finally {
    await server.close();
  }
});

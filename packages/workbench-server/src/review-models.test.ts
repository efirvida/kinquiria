import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { errorOf, withHarness } from "./test-support.js";

test("a review runs with the person's own connected models, in the application's session and without a conversation", async () => {
  const asked: { model: string; auth: string | undefined; tools: unknown; text: string }[] = [];
  const report = {
    claimed: "Eight coupons.",
    design: { holds: "partly", text: "Few." },
    analysis: { holds: "cannot_tell", text: "No fit." },
    otherExplanations: "None seen.",
    missing: "Replicates.",
    needed: "More.",
    concerns: [],
    cannotJudge: [],
  };
  // The person's own server of models, on this computer: it speaks the protocol and answers a report.
  const http = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    const { model, tools, messages } = JSON.parse(body);
    asked.push({
      model,
      auth: request.headers.authorization,
      tools,
      text: JSON.stringify(messages),
    });
    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choice: object, usage?: object) =>
      response.write(
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, finish_reason: null, delta: {}, ...choice }], ...(usage ? { usage } : {}) })}\n\n`,
      );
    send({ delta: { content: JSON.stringify(report) } });
    send(
      { finish_reason: "stop" },
      { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 },
    );
    response.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  assert.ok(address !== null && typeof address === "object");
  try {
    await withHarness(async ({ call, raw, fixture }) => {
      const subject = { kind: "data", id: "data/coupons.csv" } as const;
      const none = errorOf(await raw("reviews.create", { subject, level: "review" }));
      assert.equal(none.code, "agent_unavailable");
      await call("providers.connect", {
        id: "ollama",
        authMethod: "local",
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
      });
      const waiting = errorOf(await raw("reviews.create", { subject, level: "review" }));
      assert.equal(waiting.code, "model_not_chosen", "connected, and nobody chose a model");
      assert.deepEqual(await call("agent.status", {}), {
        available: true,
        setUp: true,
        local: true,
      });
      const unchosen = errorOf(await raw("agent.session.create", { kind: "research" }));
      assert.equal(unchosen.code, "model_not_chosen");
      const model = (id: string) => ({ provider: "ollama", id, family: id });
      await call("routing.set", { scope: "user", kind: "conversation", model: model("talk") });
      await call("routing.set", {
        scope: "user",
        kind: "reviewing",
        models: [model("one"), model("two")],
      });
      const { id } = await call("reviews.create", { subject, level: "review" });
      await call("reviews.start", { id });
      let review = await call("reviews.get", { id });
      for (let i = 0; i < 500 && review.running; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        review = await call("reviews.get", { id });
      }
      assert.equal(review.step, "finished", JSON.stringify(review.rounds[0]?.reports));
      assert.deepEqual(asked.map((one) => one.model).sort(), ["one", "two"]);
      assert.ok(asked.every((one) => one.tools === undefined && /C01,420/.test(one.text)));
      assert.deepEqual(review.used, { tokens: 2000 }, "a server of one's own has no price");

      // A key of the person never goes to a model, also when it is in what is reviewed.
      const secret = "sk-kept-by-the-person-0123456789";
      await call("providers.connect", {
        id: "openai",
        authMethod: "api_key",
        credential: { kind: "value", value: secret },
      });
      writeFileSync(join(fixture.projectDir, "data", "leak.csv"), `key\n${secret}\n`);
      const leak = await call("reviews.create", {
        subject: { kind: "data", id: "data/leak.csv" },
        level: "review",
      });
      const refused = errorOf(await raw("reviews.start", { id: leak.id }));
      assert.match(refused.message, /credential cannot be sent/);
      assert.equal(asked.length, 2);
    });
  } finally {
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
  }
});

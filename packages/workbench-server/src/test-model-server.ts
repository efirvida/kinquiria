/**
 * A server of models that stands in for the person's own in the tests: it speaks the OpenAI protocol on this computer
 * and answers what the test decides. Not a test file.
 */
import { createServer } from "node:http";

export interface Asked {
  readonly model: string;
  /** The names of the tools it was offered. */
  readonly tools: readonly string[];
  readonly messages: readonly { readonly role: string; readonly content: unknown }[];
  /** Everything it was sent, as text. */
  readonly text: string;
  readonly authorization: string | undefined;
}
export type Said =
  | string
  | { readonly call: string; readonly input: object }
  | { readonly calls: readonly { readonly call: string; readonly input: object }[] }
  | { readonly status: number };

export interface ModelServer {
  readonly baseUrl: string;
  readonly asked: Asked[];
  close(): Promise<void>;
}

export async function modelServer(
  answer: (asked: Asked, signal: AbortSignal) => Said | Promise<Said>,
): Promise<ModelServer> {
  const asked: Asked[] = [];
  let calls = 0;
  const http = createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    const body = JSON.parse(text);
    const one: Asked = {
      model: body.model,
      tools: (body.tools ?? []).map((tool: { function: { name: string } }) => tool.function.name),
      messages: body.messages,
      text,
      authorization: request.headers.authorization,
    };
    asked.push(one);
    const gone = new AbortController();
    response.on("close", () => gone.abort());
    const said = await answer(one, gone.signal);
    if (gone.signal.aborted) return;
    if (typeof said === "object" && "status" in said) {
      response.writeHead(said.status, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "secret-looking detail of the server" } }));
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choice: object, usage?: object) =>
      response.write(
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, finish_reason: null, delta: {}, ...choice }], ...(usage ? { usage } : {}) })}\n\n`,
      );
    const usage = { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 };
    if (typeof said === "string") {
      send({ delta: { content: said } });
      send({ finish_reason: "stop" }, usage);
    } else {
      const wanted = "calls" in said ? said.calls : [said];
      send({
        delta: {
          tool_calls: wanted.map(({ call, input }, index) => ({
            index,
            id: `call-${++calls}`,
            type: "function",
            function: { name: call, arguments: JSON.stringify(input) },
          })),
        },
      });
      send({ finish_reason: "tool_calls" }, usage);
    }
    response.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    asked,
    async close() {
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
    },
  };
}

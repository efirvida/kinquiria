#!/usr/bin/env node
/**
 * A fake ACP agent for the driver's tests only. It speaks newline-delimited
 * JSON-RPC 2.0 on stdio and behaves according to ACP_SCENARIO. It is not a
 * product surface and it must never be shipped.
 */
const scenario = process.env.ACP_SCENARIO ?? "happy";

let sessionId = "session-1";
let buffer = "";

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const respond = (id, result) => send({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });

const chunk = (text) =>
  notify("session/update", {
    sessionId,
    update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
  });

function happy(id) {
  chunk("Hello");
  chunk(" there");
  respond(id, { stopReason: "end_turn" });
}

function cancel(id) {
  // A chunk first, so the test knows the turn is really in progress before it cancels.
  chunk("working");
  cancels.push(id);
}

function permission(id) {
  const requestId = 900 + id;
  send({
    jsonrpc: "2.0",
    id: requestId,
    method: "session/request_permission",
    params: {
      sessionId,
      toolCall: {
        toolCallId: "call-1",
        title: "Write analysis/out.csv",
        kind: "edit",
        locations: [{ path: "/tmp/project/analysis/out.csv" }],
      },
      options: [
        { optionId: "allow", name: "Allow once", kind: "allow_once" },
        { optionId: "reject", name: "Reject", kind: "reject_once" },
      ],
    },
  });
  answers.set(
    requestId,
    (result) => {
      const outcome = result?.outcome?.outcome;
      const optionId = result?.outcome?.optionId;
      chunk(`decision:${outcome === "selected" ? optionId : "cancelled"}`);
      respond(id, { stopReason: "end_turn" });
    },
  );
}

function tool(id) {
  notify("session/update", {
    sessionId,
    update: {
      sessionUpdate: "tool_call",
      toolCallId: "call-7",
      title: "Run pytest",
      kind: "execute",
      status: "in_progress",
      rawInput: { command: "pytest -q" },
    },
  });
  notify("session/update", {
    sessionId,
    update: {
      sessionUpdate: "tool_call_update",
      toolCallId: "call-7",
      status: "failed",
      rawOutput: "1 failed",
    },
  });
  respond(id, { stopReason: "end_turn" });
}

const cancels = [];
const answers = new Map();

const handle = (message) => {
  const { id, method, params, result } = message;
  if (method === undefined) {
    // A response to a request we made (permission).
    answers.get(id)?.(result);
    answers.delete(id);
    return;
  }
  if (method === "initialize") {
    if (scenario === "badversion")
      return respond(id, { protocolVersion: 2, agentCapabilities: {} });
    return respond(id, {
      protocolVersion: 1,
      agentCapabilities: { promptCapabilities: { image: false, audio: false } },
    });
  }
  if (method === "session/new") {
    if (scenario === "new-session-fails")
      return fail(id, -32000, "the agent refused the session");
    return respond(id, { sessionId });
  }
  if (method === "session/cancel") {
    const pending = cancels.shift();
    if (pending !== undefined) respond(pending, { stopReason: "cancelled" });
    return undefined;
  }
  if (method === "session/prompt") {
    if (scenario === "unknown-session") return fail(id, -32002, "unknown session");
    if (scenario === "hang") return undefined;
    if (scenario === "cancel") return cancel(id);
    if (scenario === "permission") return permission(id);
    if (scenario === "tool") return tool(id);
    if (scenario === "refuse") return respond(id, { stopReason: "refusal" });
    return happy(id);
  }
  if (method === "$/cancel_request") return undefined;
  return fail(id ?? 0, -32601, `method not found: ${method}`);
};

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunkText) => {
  buffer += chunkText;
  for (;;) {
    const at = buffer.indexOf("\n");
    if (at < 0) return;
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (line === "") continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stderr.write(`fake agent: unparsable line\n`);
      continue;
    }
    handle(message);
  }
});
process.stdin.on("end", () => process.exit(0));

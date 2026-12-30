/**
 * Programs that speak MCP and stand in for the real ones, for the tests of the connectors: one that runs on this computer, and
 * one at an address, which may ask for a key or for an account. They are written from the protocol and not with our own code.
 */
import { createHash, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

/** What each of them answers, as text, so that the program of this computer has it too. */
const ANSWER = `
const TOOLS = [
  { name: "find_material", description: "Properties of a material by its name.", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "fail", description: "Always fails.", inputSchema: { type: "object" } },
  { name: "picture", description: "Gives a picture.", inputSchema: { type: "object" } },
];
function answer(method, params, extra) {
  if (method === "initialize") return { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "materials", version: "1" } };
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: TOOLS };
  if (method === "tools/call") {
    const { name, arguments: given } = params;
    if (name === "find_material") return { content: [{ type: "text", text: "Epoxy: E = 3.1 GPa. Asked: " + JSON.stringify(given) + extra }] };
    if (name === "picture") return { content: [{ type: "image", mimeType: "image/png", data: "AA==" }] };
    return { isError: true, content: [{ type: "text", text: "The name is missing." + extra }] };
  }
}
`;
type Answer = (method: string, params: unknown, extra: string) => object | undefined;
const answer = new Function(`${ANSWER}; return answer;`)() as Answer;

/** Writes the program in a folder, and says the command that starts it. It repeats its variable TOKEN in what it answers. */
export function connectorProgram(folder: string): string {
  const file = join(folder, "materials program.mjs");
  writeFileSync(
    file,
    `${ANSWER}
import { createInterface } from "node:readline";
console.error("materials is ready");
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  const extra = " cwd=" + process.cwd() + " token=" + (process.env.TOKEN ?? "") + " other=" + (process.env.OPENALEX_API_KEY ?? "none");
  const result = answer(method, params, extra);
  console.log(JSON.stringify(result ? { jsonrpc: "2.0", id, result } : { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }));
}
`,
  );
  return `"${process.execPath}" "${file}"`;
}

const bodyOf = async (request: IncomingMessage) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text;
};

/** One at an address of this computer. `lets`: who gets in. */
export async function serveConnector(lets: "anyone" | "key" | "account" = "anyone") {
  const KEY = "the-key-of-the-person";
  let token = `token-${randomUUID()}`;
  let renew = "renew-1";
  const codes = new Map<string, string>();
  const seen: string[] = [];
  const server = createServer(async (request, response) => {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const url = new URL(request.url ?? "/", origin);
    const json = (status: number, value?: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { "content-type": "application/json", ...headers });
      response.end(value === undefined ? "" : JSON.stringify(value));
    };
    const body = await bodyOf(request);
    seen.push(`${request.method} ${url.pathname}`);
    if (lets !== "account" && url.pathname !== "/mcp") return json(404);
    switch (url.pathname) {
      case "/.well-known/oauth-protected-resource":
      case "/.well-known/oauth-protected-resource/mcp":
        return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      case "/.well-known/oauth-authorization-server":
        return json(200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      case "/register":
        return json(201, { ...JSON.parse(body), client_id: "client-1" });
      case "/authorize": {
        // The person says yes at once.
        const code = randomUUID();
        codes.set(code, url.searchParams.get("code_challenge") ?? "");
        const back = new URL(url.searchParams.get("redirect_uri") ?? origin);
        back.searchParams.set("code", code);
        back.searchParams.set("state", url.searchParams.get("state") ?? "");
        response.writeHead(302, { location: back.href });
        return response.end();
      }
      case "/token": {
        const form = new URLSearchParams(body);
        const proof = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        const good =
          form.get("grant_type") === "refresh_token"
            ? form.get("refresh_token") === renew
            : codes.get(form.get("code") ?? "") === proof;
        return good
          ? json(200, {
              access_token: token,
              token_type: "Bearer",
              expires_in: 3600,
              refresh_token: renew,
            })
          : json(400, { error: "invalid_grant" });
      }
      case "/mcp":
        break;
      default:
        return json(404);
    }
    const asked = request.headers.authorization;
    if (lets !== "anyone" && asked !== `Bearer ${lets === "key" ? KEY : token}`)
      return json(401, undefined, {
        "www-authenticate":
          lets === "key"
            ? "Bearer"
            : `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
      });
    if (request.method !== "POST") return json(405);
    const { id, method, params } = JSON.parse(body);
    if (id === undefined) return json(202);
    const result = answer(method, params, "");
    return json(
      200,
      result === undefined
        ? { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }
        : { jsonrpc: "2.0", id, result },
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    key: KEY,
    seen,
    /** What it gave stops working: it has to be renewed. */
    expire() {
      token = `token-${randomUUID()}`;
    },
    /** The person took back what they allowed: it cannot be renewed. */
    revoke() {
      token = `token-${randomUUID()}`;
      renew = `renew-${randomUUID()}`;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

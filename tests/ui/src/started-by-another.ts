import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** The application as another program starts it: `kinquiria mcp <folder>`, spoken to over its input and output. */
export function startedByAnother(program: string, args: readonly string[], env: Record<string, string>) {
  const child = spawn(program, args, { env, stdio: ["pipe", "pipe", "ignore"] });
  const answers = new Map<number, (answer: { result?: { tools?: { name: string }[]; content?: { text: string }[] } }) => void>();
  const other: string[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const { id, ...answer } = JSON.parse(line);
      answers.get(id)?.(answer);
    } catch {
      other.push(line);
    }
  });
  let last = 0;
  const ask = (method: string, params: object = {}) =>
    new Promise<{ result?: { tools?: { name: string }[]; content?: { text: string }[] } }>((done) => {
      answers.set(++last, done);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: last, method, params })}\n`);
    });
  const ended = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
  return { ask, other, async close() { child.stdin.end(); return ended; } };
}

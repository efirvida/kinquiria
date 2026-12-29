import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";

/** What is done in a child process of its own: the code of plugins runs there, and npm. */
export type ChildWork = "catalog" | "install" | "remove";
export type ChildAnswer = { readonly value: unknown } | { readonly problem: string };

/** Does this in a short-lived child process, which behaves as plain Node, and gives what it answers or throws what it says. */
export function inChild<T>(work: ChildWork, input: object, limitMs: number): Promise<T> {
  const worker = fileURLToPath(new URL("./plugins-worker.js", import.meta.url));
  return new Promise<T>((resolve, reject) => {
    const child = spawn(process.execPath, [worker, work], {
      ...OWN_GROUP,
      // Electron's binary runs as plain Node with this variable.
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "ignore"],
    });
    // npm is a child of this one: they end together, and with the application.
    const end = () => endTree(child.pid);
    process.once("exit", end);
    child.once("close", () => process.off("exit", end));
    const timer = setTimeout(() => {
      end();
      reject(new Error(`It took more than ${Math.round(limitMs / 1000)} seconds.`));
    }, limitMs);
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", () => {
      clearTimeout(timer);
      let answer: ChildAnswer;
      try {
        // A plugin may write to the output too: the answer is the last line.
        answer = JSON.parse(out.trimEnd().split("\n").at(-1) ?? "") as ChildAnswer;
      } catch {
        return reject(new Error("It ended without an answer."));
      }
      if ("problem" in answer) reject(new Error(answer.problem));
      else resolve(answer.value as T);
    });
    child.stdin.end(JSON.stringify(input));
  });
}

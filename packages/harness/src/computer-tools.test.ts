import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ComputersPort,
  computerTools,
  type JobPermission,
  type JobPlan,
} from "./computer-tools.js";

const ASKS = {
  computer: "hpc",
  path: "analysis/fit.py",
  queue: "cpu",
  minutes: 30,
  cores: 2,
  memory_gb: 4,
};
const rig = (options: { answers?: boolean[]; versions?: string[]; refuses?: string } = {}) => {
  const asked: JobPermission[] = [];
  const sent: JobPlan[] = [];
  const answers = [...(options.answers ?? [true])];
  const versions = [...(options.versions ?? [])];
  const port: ComputersPort = {
    read: async () => ({ computers: [] }),
    job: async (id) => (id === "J-1" ? { job: { id }, printed: "x".repeat(9_000) } : undefined),
    plan: async ({ files, before = "module load python", environment, ...request }) => {
      if (options.refuses !== undefined) throw new Error(options.refuses);
      const version = versions.shift() ?? "a";
      return {
        ...request,
        ...(environment === true ? { environment: { name: "fatigue-fe", lock: "1afcf942" } } : {}),
        before,
        runsOn: "queues",
        holder: "",
        files: [request.path, ...files].map((path) => ({ path, bytes: 1 })),
        code: `print("${version}")`,
        version,
      };
    },
    send: async (plan) => {
      sent.push(plan);
      return { id: "J-9" };
    },
  };
  const ui = {
    hasUI: true,
    confirm: async () => false,
    permit: async (_title: string, _message: string, permission: JobPermission) => {
      asked.push(permission);
      return answers.shift() ?? false;
    },
  };
  const tools = computerTools(port);
  const run = async (name: string, params: object, context: object = { ui }) => {
    const tool = tools.find((one) => one.name === name);
    const answer = await tool?.execute(params as never, context as never);
    return JSON.parse(answer?.content[0]?.text ?? "") as Record<string, unknown>;
  };
  return { run, asked, sent };
};

describe("the agent and other computers", () => {
  it("sends a job only when the person says so, with all of it in sight", async () => {
    const { run, asked, sent } = rig({ answers: [false, true] });
    assert.deepEqual(await run("computers_send", ASKS), { status: "declined" });
    assert.equal(sent.length, 0);
    assert.deepEqual(await run("computers_send", { ...ASKS, files: ["data/a.csv"] }), {
      status: "sent",
      job: "J-9",
      files: ["analysis/fit.py", "data/a.csv"],
    });
    assert.deepEqual(asked[1], {
      kind: "job",
      computer: "hpc",
      path: "analysis/fit.py",
      queue: "cpu",
      maxSeconds: 1800,
      cores: 2,
      memoryGb: 4,
      gpus: 0,
      before: "module load python",
      runsOn: "queues",
      holder: "",
      files: [
        { path: "analysis/fit.py", bytes: 1 },
        { path: "data/a.csv", bytes: 1 },
      ],
      code: 'print("a")',
    });
  });

  it("asks again when a file changed while the person was answering, and sends what they saw last", async () => {
    const { run, asked, sent } = rig({ answers: [true, true], versions: ["a", "b", "b"] });
    assert.equal((await run("computers_send", ASKS)).status, "sent");
    assert.deepEqual(
      asked.map(({ code, moved }) => [code, moved]),
      [
        ['print("a")', undefined],
        ['print("b")', true],
      ],
    );
    assert.deepEqual(
      sent.map(({ version }) => version),
      ["b"],
    );
  });

  it("asks nobody about what cannot be sent, and sends nothing where there is no person", async () => {
    const refused = rig({ refuses: "A job in cpu cannot take that long." });
    await assert.rejects(refused.run("computers_send", ASKS), /cannot take that long/);
    assert.equal(refused.asked.length, 0);
    const alone = rig();
    assert.equal((await alone.run("computers_send", ASKS, {})).status, "unavailable");
    assert.equal(alone.sent.length, 0);
  });

  it("reads the last lines that a job printed", async () => {
    const { run } = rig();
    const { printed } = await run("computers_read", { job: "J-1" });
    assert.equal(String(printed).length, 8_000 + "(cut) … ".length);
    assert.equal((await run("computers_read", { job: "J-2" })).status, "not_found");
  });
});
